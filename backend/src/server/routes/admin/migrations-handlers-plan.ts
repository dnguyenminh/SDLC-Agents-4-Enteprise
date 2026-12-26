/**
 * SA4E-479 FEAT-003 — the read-only routes of the Migrations console: plan, rollback-plan and
 * verify (FSD UC-02, UC-04, UC-05). Nothing here writes to the database; a plan is stored in the
 * TTL plan store and audited (MIGRATION_PLAN / MIGRATION_VERIFY). The executor runs on a dedicated
 * context (TDD D2: synthetic env, never `process.env`).
 */
import type { ExecContext, PlanEffects } from '../../../modules/memory/migrations/console/models/ExecutorContract.js';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';
import type { MigrationDescriptor } from '../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { PlanKind, PlanRecord } from '../../../modules/memory/migrations/console/models/PlanRecord.js';
import type { TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import {
  MigrationIdSchema, PlanRequestSchema, PlanResponseSchema, VerifyRequestSchema,
} from '../../../modules/memory/migrations/console/models/api-schemas.js';
import { getDescriptor, supportsEngine } from '../../../modules/memory/migrations/console/registry/MigrationRegistry.js';
import type { ConsoleUser } from './migrations-auth.js';
import { auditActorOf } from './migrations-auth.js';
import { jsonResponse, parseOrThrow, validatedBody } from './migrations-errors.js';
import { syntheticEnv } from './migrations-context.js';
import type { MigrationConsoleServices } from './migrations-services.js';

/** Parse the `:id` path parameter; only registry ids exist (BR-04). @throws UNKNOWN_MIGRATION */
export function parseMigrationId(raw: string): string {
  const res = MigrationIdSchema.safeParse(raw);
  if (!res.success) throw new ConsoleError('UNKNOWN_MIGRATION', `unknown migration id '${raw}'`);
  return res.data;
}

/** An empty JSON body (these routes take no fields; the strict `{}` schema still rejects extras). */
export async function emptyBody(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  return c.req.json().catch(() => ({}));
}

/** Refuse a rollback for an id whose descriptor has no tested rollback (405, D7). */
export function assertRollbackSupported(descriptor: MigrationDescriptor): void {
  if (descriptor.rollback === null) {
    throw new ConsoleError('ROLLBACK_NOT_SUPPORTED', `${descriptor.id} has no rollback`);
  }
}

/** Refuse an id the current engine cannot run (409, TDD 3.1). */
export function assertEngineSupported(descriptor: MigrationDescriptor, engine: string): void {
  if (!supportsEngine(descriptor, engine as TargetInfo['engine'])) {
    throw new ConsoleError('ENGINE_NOT_SUPPORTED', `${descriptor.id} does not run on ${engine}`);
  }
}

/** `POST /:id/plan` and `POST /:id/rollback/plan` — dry run + stored plan (TDD 6.1). */
export async function planMigration(
  c: any, svc: MigrationConsoleServices, user: ConsoleUser, kind: PlanKind, projectId: string,
): Promise<Response> {
  const descriptor = getDescriptor(parseMigrationId(c.req.param('id')));
  parseOrThrow(PlanRequestSchema, await emptyBody(c));
  if (kind === 'rollback') assertRollbackSupported(descriptor);
  const target = await svc.resolveTarget();
  assertEngineSupported(descriptor, target.engine);
  const opened = await svc.openContext(target, syntheticEnv(descriptor, target, user.username, projectId), new AbortController().signal);
  try {
    const effects = await planEffectsOf(svc, descriptor, kind, opened.ctx);
    const plan = await createPlanFrom(svc, descriptor, kind, target, user, effects, opened.ctx);
    await auditPlan(svc, user, descriptor.id, plan.planHash);
    return jsonResponse(validatedBody(PlanResponseSchema, planBody(plan, effects, descriptor)));
  } finally {
    await opened.close();
  }
}

/** Store the hashed plan for one computed effects set (TDD 6.1 hash input). */
async function createPlanFrom(
  svc: MigrationConsoleServices, descriptor: MigrationDescriptor, kind: PlanKind, target: TargetInfo,
  user: ConsoleUser, effects: PlanEffects, ctx: ExecContext,
): Promise<PlanRecord> {
  return svc.plans.create(user.userId, {
    migrationId: descriptor.id, kind, database: target.database, engine: target.engine,
    effectsChecksum: effects.effectsChecksum, ledgerSnapshot: effects.ledgerSnapshot,
    stateFingerprint: await svc.createExecutor(descriptor).stateFingerprint(ctx),
  });
}

/** `POST /:id/verify` — read-only check; audits the outcome (FSD UC-04, UC-09). */
export async function verifyMigration(
  c: any, svc: MigrationConsoleServices, user: ConsoleUser, projectId: string,
): Promise<Response> {
  const descriptor = getDescriptor(parseMigrationId(c.req.param('id')));
  parseOrThrow(VerifyRequestSchema, await emptyBody(c));
  const target = await svc.resolveTarget();
  assertEngineSupported(descriptor, target.engine);
  const opened = await svc.openContext(target, syntheticEnv(descriptor, target, user.username, projectId), new AbortController().signal);
  try {
    const result = await svc.createExecutor(descriptor).verify(opened.ctx);
    await svc.audit.record(auditActorOf(user), 'MIGRATION_VERIFY', {
      migrationId: descriptor.id, result: result.ok ? 'pass' : 'fail', impersonating: user.impersonating,
    });
    return jsonResponse({ ok: result.ok, status: result.status, checks: verifyChecks(result.report) });
  } finally {
    await opened.close();
  }
}

/** The effects of one kind (rollbackPlan is optional on the contract but required by the 405). */
async function planEffectsOf(
  svc: MigrationConsoleServices, descriptor: MigrationDescriptor, kind: PlanKind, ctx: ExecContext,
): Promise<PlanEffects> {
  const executor = svc.createExecutor(descriptor);
  if (kind === 'apply') return executor.plan(ctx);
  if (!executor.rollbackPlan) throw new ConsoleError('ROLLBACK_NOT_SUPPORTED', `${descriptor.id} has no rollback`);
  return executor.rollbackPlan(ctx);
}

/** MIGRATION_PLAN audit entry (a failure aborts the plan — fail-closed, BR-09 spirit). */
async function auditPlan(svc: MigrationConsoleServices, user: ConsoleUser, id: string, planHash: string): Promise<void> {
  await svc.audit.record(auditActorOf(user), 'MIGRATION_PLAN', {
    migrationId: id, planHash, jobId: null, impersonating: user.impersonating,
  });
}

/** PlanEffects + PlanRecord -> the PlanResponseSchema body (risk text is a plan warning, R2). */
export function planBody(
  plan: { planId: string; planHash: string; expiresAt: number }, effects: PlanEffects, descriptor: MigrationDescriptor,
): Record<string, unknown> {
  return {
    planId: plan.planId, planHash: plan.planHash, expiresAt: new Date(plan.expiresAt).toISOString(),
    effects: [...effects.statements], sql: [...effects.statements],
    rowCounts: numericReport(effects.report),
    warnings: [descriptor.risk, ...effects.warnings],
  };
}

/** Top-level finite numbers of an executor report (the plan's row counts). */
function numericReport(report: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(report)) {
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** VerifyResult.report -> human-readable check lines (steps when present, scalars otherwise). */
export function verifyChecks(report: Record<string, unknown>): string[] {
  const steps = report.steps;
  if (Array.isArray(steps)) {
    return steps.map((s) => {
      const item = s as { step?: unknown; present?: unknown };
      return `${item.present === true ? 'PASS' : 'FAIL'} ${String(item.step ?? '?')}`;
    });
  }
  return Object.entries(report)
    .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => `${k}=${String(v)}`);
}