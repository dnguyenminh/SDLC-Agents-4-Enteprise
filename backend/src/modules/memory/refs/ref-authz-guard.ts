/**
 * SA4E-481: Fail-closed authorization guard for `/api/kb/refs/*`.
 * Enforces SEC-01 (multi-owner & orphaned branch -> Admin), SEC-02 (project membership),
 * SEC-03 (least-privilege CI token `KB_REF_FINALIZE_CI`), and SEC-08 (denied audit event).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { REF_ERROR_CODES, RefOperationError, type TriggerSource } from './ref-models.js';

const logger = pino({ name: 'ref-authz-guard' });

export interface RefActor {
  id: string;
  permissions: readonly string[];
  roles?: readonly string[];
  projectIds?: readonly string[];
  isCiToken?: boolean;
  ciProjectAllowlist?: readonly string[];
}

export interface FinalizeAuthzContext {
  actor: RefActor;
  projectId: string;
  refName: string;
  triggerSource?: TriggerSource;
  override?: boolean;
  requestId?: string;
}

const ADMIN_PERMISSIONS = new Set(['KB_MANAGE', 'RBAC_MANAGE']);
const CI_FINALIZE_SCOPE = 'KB_REF_FINALIZE_CI';

/** True when actor holds Admin permission (`KB_MANAGE` or `RBAC_MANAGE`). */
export function isAdminActor(actor: RefActor): boolean {
  if (actor.isCiToken) return false;
  return actor.permissions.some((p) => ADMIN_PERMISSIONS.has(p));
}

/** True when actor is a least-privilege CI token with `KB_REF_FINALIZE_CI`. */
export function isCiFinalizeActor(actor: RefActor): boolean {
  return Boolean(actor.isCiToken) && actor.permissions.includes(CI_FINALIZE_SCOPE);
}

/** Emit structured security event on denied 403 / 409 operations (SEC-08). */
export function logRefSecurityDenied(
  event: 'kb.ref.finalize.denied' | 'kb.ref.reconcile.denied',
  details: { actor: string; projectId: string; refName?: string; reason: string; requestId?: string },
): void {
  logger.warn({ event, ...details }, `[ref-authz] ${event}`);
}

/** Assert actor has access to `projectId` (SEC-02: prevents cross-project IDOR). */
export function assertProjectAccess(actor: RefActor, projectId: string, requestId?: string): void {
  if (!projectId || !projectId.trim()) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'projectId must be a non-empty string');
  }
  if (isAdminActor(actor)) return;
  if (isCiFinalizeActor(actor)) {
    const allow = actor.ciProjectAllowlist ?? [];
    if (allow.includes(projectId) || allow.includes('*')) return;
    logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId, reason: 'ci-project-not-allowlisted', requestId });
    throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'CI token is not permitted for this project');
  }
  const projects = actor.projectIds;
  if (!projects || projects.length === 0 || (!projects.includes(projectId) && !projects.includes('*'))) {
    logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId, reason: 'project-access-denied', requestId });
    throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'Caller does not have access to this project');
  }
}

/** Load distinct owners (`user_id ?? owner`) from active WORKSPACE rows for `(projectId, refName)`. */
async function loadDistinctBranchOwners(
  db: DatabaseAdapter, projectId: string, refName: string,
): Promise<Set<string>> {
  const rows = await db.allAsync<{ user_id: string | null; owner: string | null }>(
    `SELECT user_id, owner FROM knowledge_entries
     WHERE project_id = ? AND scope = 'WORKSPACE' AND archived = 0 AND ref_name = ? AND ref_name IS NOT NULL`,
    [projectId, refName],
  );
  const owners = new Set<string>();
  for (const row of rows) {
    const id = (row.user_id && row.user_id.trim()) || (row.owner && row.owner.trim()) || '';
    if (id) owners.add(id);
  }
  return owners;
}

/** Enforce CI token least-privilege restrictions (SEC-03). */
function assertCiRules(ctx: FinalizeAuthzContext): void {
  if (ctx.override) {
    logRefSecurityDenied('kb.ref.finalize.denied', {
      actor: ctx.actor.id, projectId: ctx.projectId, refName: ctx.refName, reason: 'ci-override-forbidden', requestId: ctx.requestId,
    });
    throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'CI tokens cannot use manual override');
  }
  if (ctx.triggerSource && ctx.triggerSource !== 'ci') {
    logRefSecurityDenied('kb.ref.finalize.denied', {
      actor: ctx.actor.id, projectId: ctx.projectId, refName: ctx.refName, reason: 'ci-invalid-trigger', requestId: ctx.requestId,
    });
    throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'CI tokens may only invoke triggerSource=ci');
  }
}

/** Assert caller is authorized to finalize `(projectId, refName)` — runs BEFORE `dryRun`. */
export async function assertCanFinalize(db: DatabaseAdapter, ctx: FinalizeAuthzContext): Promise<void> {
  assertProjectAccess(ctx.actor, ctx.projectId, ctx.requestId);
  if (isAdminActor(ctx.actor)) return;
  if (isCiFinalizeActor(ctx.actor)) {
    assertCiRules(ctx);
    return;
  }
  const distinctOwners = await loadDistinctBranchOwners(db, ctx.projectId, ctx.refName);
  // SEC-01: single owner matching actor => allowed; multi-owner (>1) or orphaned (0) => Admin only.
  if (distinctOwners.size === 1 && distinctOwners.has(ctx.actor.id)) return;
  const reason = distinctOwners.size === 0 ? 'orphaned-branch-requires-admin'
    : distinctOwners.size > 1 ? 'multi-owner-branch-requires-admin' : 'not-branch-owner';
  logRefSecurityDenied('kb.ref.finalize.denied', {
    actor: ctx.actor.id, projectId: ctx.projectId, refName: ctx.refName, reason, requestId: ctx.requestId,
  });
  throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, `Finalize denied: ${reason}`);
}

/** Assert caller can pass `allowEmptyActiveRefs: true` on `/reconcile` (ADR-07, SEC-03). */
export function assertCanReconcileEmpty(actor: RefActor, projectId: string, requestId?: string): void {
  if (isAdminActor(actor)) return;
  logRefSecurityDenied('kb.ref.reconcile.denied', {
    actor: actor.id, projectId, reason: 'empty-refs-override-requires-admin', requestId,
  });
  throw new RefOperationError(REF_ERROR_CODES.FORBIDDEN, 403, 'allowEmptyActiveRefs requires Admin permission');
}
