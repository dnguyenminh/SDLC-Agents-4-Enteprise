/**
 * SA4E-157 — Enrichment Status Route (facade).
 * GET /api/v1/enrichment/status — returns current LLM enrichment progress.
 * GET /api/v1/enrichment/failures + POST retry-failed / reconcile-orphans
 * (SA4E-338 S1: admin-gated, rate-limited, project-scoped).
 * JWT auth required (backend is remote), no admin permission check (read-only data).
 *
 * Implementation submodules (same directory):
 * - enrichment-status-response.ts — status payload aggregation (BR-02/BR-08)
 */

import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { jwtAuth } from '../middleware/jwt-auth.js';
import { rateLimiter } from '../middleware/rate-limiter.js';
import { recordAudit } from '../../admin/admin-db.js';
import { resolveJwtIdentity, requireEnrichmentAdmin, identityDenied } from './enrichment-auth-guard.js';
import { buildStatusResponse } from './enrichment-status-response.js';
import type { TaskWorker } from '../../modules/memory/task-queue/TaskWorker.js';

/** SA4E-338 S1 (D-SEC-02): max FAILED tasks re-queued per retry call. */
const RETRY_FAILED_LIMIT = 500;

/**
 * Create enrichment status route group.
 * @param registry Module registry for accessing TaskWorker
 * @param logger Pino logger instance
 * @returns Hono app with enrichment status routes
 */
export function createEnrichmentStatusRoutes(registry: ModuleRegistry, logger: Logger): Hono {
  const app = new Hono();
  // Every call carries a JWT (the backend is remote). /status is read-only (no admin check);
  // the three routes below are rate-limited AND admin-gated — see authorizeAdmin.
  app.get('/enrichment/status', jwtAuth, (c) => handleStatus(c, registry, logger));
  app.get('/enrichment/failures', rateLimiter, jwtAuth, (c) => handleFailures(c, registry, logger));
  app.post('/enrichment/retry-failed', rateLimiter, jwtAuth, (c) => handleRetryFailed(c, registry, logger));
  app.post('/enrichment/reconcile-orphans', rateLimiter, jwtAuth, (c) => handleReconcile(c, registry, logger));
  return app;
}
type Ctx = Context;
/** The 503 of an uninitialised TaskWorker. */
function workerUnavailable(c: Ctx) {
  return c.json({ error: 'Enrichment service unavailable', details: 'TaskWorker not initialized' }, 503);
}
/** The 500 of a failed handler — logged with its label, the message is returned to the caller. */
function failed(c: Ctx, logger: Logger, err: any, logLabel: string, message: string) {
  logger.error({ err }, logLabel);
  return c.json({ error: message, details: err.message }, 500);
}
/** The authorised context of an admin route: the verified identity + the TaskWorker (or the denial/503 Response). */
async function authorizeAdmin(c: Ctx, registry: ModuleRegistry, logger: Logger) {
  const identity = await resolveJwtIdentity(c);
  if (!identity.ok) return identityDenied(c, identity);
  const denied = await requireEnrichmentAdmin(c, identity.identity.userId, logger);
  if (denied) return denied;
  const taskWorker = getTaskWorker(registry);
  if (!taskWorker) return workerUnavailable(c);
  return { identity: identity.identity, taskWorker };
}
/** GET /enrichment/status — the progress payload, filtered by the X-Project-Id header. */
async function handleStatus(c: Ctx, registry: ModuleRegistry, logger: Logger) {
  try {
    const taskWorker = getTaskWorker(registry);
    if (!taskWorker) return workerUnavailable(c);
    const projectId = c.req.header('X-Project-Id') || '';
    return c.json(await buildStatusResponse(taskWorker, projectId || null), 200);
  } catch (err: any) {
    return failed(c, logger, err, '[EnrichmentStatus] Failed to retrieve status', 'Failed to retrieve enrichment status');
  }
}
/**
 * GET /api/v1/enrichment/failures?limit=N — every FAILED task of the caller's project (default 200, max 1000):
 * resolved source name, stored error, retry count, completion timestamp. SA4E-338 S1 (D-SEC-01) + rev B:
 * rate-limited + admin-gated; the project scope comes from the `X-Project-Id` header (the JWT supplies identity only).
 */
async function handleFailures(c: Ctx, registry: ModuleRegistry, logger: Logger) {
  try {
    const auth = await authorizeAdmin(c, registry, logger);
    if (auth instanceof Response) return auth;
    // Clamp limit to [1, 1000] — guards against unbounded payloads and bad input.
    const rawLimit = Number(c.req.query('limit'));
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 1000) : 200;
    const projectId = auth.identity.projectId;
    const failures = await auth.taskWorker.getRepository().listFailedDetailed(limit, projectId);
    return c.json({ projectId, count: failures.length, limit, failures }, 200);
  } catch (err: any) {
    return failed(c, logger, err, '[EnrichmentStatus] Failed to list failures', 'Failed to list enrichment failures');
  }
}
/**
 * POST /api/v1/enrichment/retry-failed — reconcile orphans first, then reset FAILED tasks to pending.
 * SA4E-338 S1 (D-SEC-01/02) + rev B: `retryAllFailed` excludes terminal `budget_error:`/`llm_auth:` tasks
 * server-side and is bounded to 500 rows per call (OI-05); each mutation writes an `enrichment_retry` audit entry.
 */
async function handleRetryFailed(c: Ctx, registry: ModuleRegistry, logger: Logger) {
  try {
    const auth = await authorizeAdmin(c, registry, logger);
    if (auth instanceof Response) return auth;
    const { userId, username, projectId } = auth.identity;
    const repo = auth.taskWorker.getRepository();
    const purgedCount = await repo.reconcileOrphans(); // entries deleted but tasks remain
    if (purgedCount > 0) logger.info({ purgedCount }, '[EnrichmentStatus] Auto-purged orphan tasks before retry');
    const resetCount = await repo.retryAllFailed({ projectScope: projectId, limit: RETRY_FAILED_LIMIT });
    await writeRetryAudit(logger, userId, username, projectId, resetCount, RETRY_FAILED_LIMIT);
    logger.info({ actor: userId, projectScope: projectId, resetCount, purgedCount, limit: RETRY_FAILED_LIMIT }, '[EnrichmentStatus] Retry failed tasks');
    return c.json({ data: retryPayload(resetCount, purgedCount), error: null });
  } catch (err: any) {
    return failed(c, logger, err, '[EnrichmentStatus] Retry failed tasks error', 'Failed to retry tasks');
  }
}
/** The retry response data. */
function retryPayload(resetCount: number, purgedCount: number) {
  return {
    resetCount, purgedCount, limit: RETRY_FAILED_LIMIT, excluded: 'terminal',
    message: `${purgedCount} orphans purged, ${resetCount} failed tasks reset to pending (limit ${RETRY_FAILED_LIMIT}, terminal errors excluded)`,
  };
}
/** POST /enrichment/reconcile-orphans — delete the tasks whose entry/symbol no longer exists. */
async function handleReconcile(c: Ctx, registry: ModuleRegistry, logger: Logger) {
  try {
    const auth = await authorizeAdmin(c, registry, logger);
    if (auth instanceof Response) return auth;
    const purgedCount = await auth.taskWorker.getRepository().reconcileOrphans();
    logger.info({ purgedCount, actor: auth.identity.userId }, '[EnrichmentStatus] Reconciled orphan tasks');
    return c.json({ data: { purgedCount, message: `${purgedCount} orphan tasks deleted` }, error: null });
  } catch (err: any) {
    return failed(c, logger, err, '[EnrichmentStatus] Reconcile orphans error', 'Failed to reconcile orphans');
  }
}
/** SA4E-338 S1 (D-SEC-02): audit trail for retry mutations — audit failure never blocks the operation. */
async function writeRetryAudit(
  logger: Logger, actor: string, username: string, projectScope: string, resetCount: number, limit: number,
): Promise<void> {
  try {
    await recordAudit(actor, username, 'enrichment_retry', 'enrichment', projectScope, JSON.stringify({ resetCount, limit }));
  } catch (err) {
    logger.warn({ err, actor, projectScope }, '[EnrichmentStatus] audit write failed');
  }
}

/** Extract TaskWorker from registry via memory module (same pattern as admin routes). */
function getTaskWorker(registry: ModuleRegistry): TaskWorker | null {
  const memory = registry.getModule('memory') as any;
  return memory?.taskWorker ?? null;
}
