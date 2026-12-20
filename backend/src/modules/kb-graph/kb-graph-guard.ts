/**
 * SA4E-461 Lot 1.5 — kb-graph tool-surface guard helpers (scope binding +
 * governed audit). Split out of kb-graph-handlers.ts to respect the 200-line
 * file budget — same precedent as Lot 1 §8.2 deviation-2 (graph-scope-queries
 * split, accepted outright).
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getNodesByEntryIds } from './service/graph-scope-queries.js';
import { SCOPE_SECURITY_CODES, SCOPE_SECURITY_EVENTS } from '../../shared/scope-security-codes.js';
import type { GovernedAuditWriter } from '../memory/security/GovernedAuditWriter.js';
import { ActorResolver } from '../memory/security/ActorResolver.js';

export function jsonResult(payload: unknown, isError = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload) }], isError };
}

/** Generic refusal messages — no foreign metadata, no existence attribution (no oracle). */
export const REFUSAL_MESSAGES: Record<string, string> = {
  [SCOPE_SECURITY_CODES.ISOLATION_VIOLATION]: 'project_id argument is ignored; scope comes from authenticated context',
  [SCOPE_SECURITY_CODES.PROJECT_CONTEXT_REQUIRED]: 'Authenticated project context required',
  [SCOPE_SECURITY_CODES.ENTRY_ID_CONFLICT]: 'entry_id already exists in the graph',
  [SCOPE_SECURITY_CODES.ENDPOINT_NOT_FOUND]: 'source and target must be existing entry_ids within the authenticated project scope',
};

/**
 * FIX-461-01/04/05/06: the trusted stamp `__projectId` is the ONLY source of
 * project scope (stamped server-side AFTER strip). A caller-supplied `project_id`
 * is NEVER scope: mismatch => ISOLATION_VIOLATION (probing signal, warn + audit);
 * absent trusted context => PROJECT_CONTEXT_REQUIRED (fail-closed, IC-52).
 * §5.7.6 pt 5: `toolName` parameterized (attribution across the 5 tools).
 */
export function checkGraphScope(
  args: Record<string, unknown>, logger: Logger, toolName: string,
): { projectId: string } | { error: { code: string; message: string } } {
  const projectId = (args.__projectId as string) || undefined;
  const requested = args.project_id as string | undefined;
  if (requested !== undefined && requested !== projectId) {
    logger.warn(
      { tool: toolName, project_trusted: projectId, actor: args.__userId },
      SCOPE_SECURITY_EVENTS.GRAPH_SCOPE_MISMATCH,
    );
    return { error: { code: SCOPE_SECURITY_CODES.ISOLATION_VIOLATION, message: REFUSAL_MESSAGES[SCOPE_SECURITY_CODES.ISOLATION_VIOLATION] } };
  }
  if (!projectId) {
    return { error: { code: SCOPE_SECURITY_CODES.PROJECT_CONTEXT_REQUIRED, message: REFUSAL_MESSAGES[SCOPE_SECURITY_CODES.PROJECT_CONTEXT_REQUIRED] } };
  }
  return { projectId };
}

/**
 * §5.7.6 pt 4/6: refuse a kb-graph tool call — governed audit row
 * (GRAPH_SCOPE_VIOLATION; details carry tool+code only, redaction discipline)
 * + GRAPH_WRITE_REJECTED visibility warn for write tools. Actor from the
 * trusted __userId stamp (sentinel 'system' when absent — the row is never
 * dropped). An audit-sink failure is logged and never masks the refusal.
 */
export async function refuseScoped(
  logger: Logger, audit: GovernedAuditWriter | undefined, args: Record<string, unknown>,
  tool: string, code: string, projectId: string, write: boolean, extra?: Record<string, unknown>,
) {
  const actor = new ActorResolver().resolve(null, { userId: args.__userId as string });
  if (write) logger.warn({ tool, code, actor: actor.actor }, SCOPE_SECURITY_EVENTS.GRAPH_WRITE_REJECTED);
  if (audit) {
    try {
      // Tool names uppercased: redactDetails keeps CODE_PATTERN (uppercase) codes only.
      await audit.write({ operation: 'GRAPH_SCOPE_VIOLATION', projectId, scope: 'PROJECT', actor, details: { tool: tool.toUpperCase(), code } });
    } catch (err: any) {
      logger.warn({ err: err.message, tool }, 'graph governed-audit write failed');
    }
  }
  return jsonResult({ error: { code, message: REFUSAL_MESSAGES[code] ?? 'Request refused' }, ...(extra ?? {}) }, true);
}

/**
 * §5.7.6 pt 4: a successful mutation is audited via writeInTransaction
 * (IC-11 KB_AUDIT_WRITE_FAILED — audit failure rolls the state change back on
 * PostgreSQL; SQLite transactionAsync is a NO-OP, disclosed per B-32).
 */
export async function auditedWrite<T>(
  audit: GovernedAuditWriter | undefined, args: Record<string, unknown>,
  tool: string, projectId: string, change: () => Promise<T>,
): Promise<T> {
  if (!audit) return change();
  const actor = new ActorResolver().resolve(null, { userId: args.__userId as string });
  return audit.writeInTransaction(
    { operation: 'GRAPH_WRITE', projectId, scope: 'PROJECT', actor, details: { tool: tool.toUpperCase() } },
    change,
  );
}

/** top_n clamp — handler-level defense (TDD §5.7.3 pt 4): [1, 500]; <= 0 => 20. */
export function clampTopN(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 20;
  return Math.min(Math.floor(n), 500);
}

/**
 * FIX-461-04 layer 1 (SEC-461-09): does the caller-supplied entry_id already
 * exist INSIDE the caller's project? Auto-generated custom-* ids cannot clash
 * (undefined => false). Project-scoped + parameterised (Lot 1 helper) — a
 * foreign hit resolves to NOTHING here (layer 2 in nodes.ts catches it).
 */
export async function entryIdClashesInProject(
  db: DatabaseAdapter, entryId: string | undefined, projectId: string,
): Promise<boolean> {
  if (!entryId) return false;
  const clash = await getNodesByEntryIds(db, [entryId], projectId, 1);
  return clash.length > 0;
}

/**
 * FIX-461-05 (SEC-461-10): do BOTH endpoints resolve to DISTINCT nodes inside
 * the caller's project? Missing/foreign/self-loop => false => ENDPOINT_NOT_FOUND
 * (ONE generic code — no existence oracle, TDD §5.7.2 pt 3).
 */
export async function endpointsResolveInProject(
  db: DatabaseAdapter, source: string, target: string, projectId: string,
): Promise<boolean> {
  const resolved = await getNodesByEntryIds(db, [source, target], projectId, 2);
  return new Set(resolved.map(n => n.id)).size >= 2;
}
