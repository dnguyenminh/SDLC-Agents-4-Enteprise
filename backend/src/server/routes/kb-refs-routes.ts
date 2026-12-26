/**
 * SA4E-481: Hono REST routes for `/api/kb/refs/*` (TDD §5.1–5.5).
 *   GET  /api/kb/refs/active
 *   POST /api/kb/refs/finalize
 *   POST /api/kb/refs/reconcile
 * Enforces strict Bearer auth (401, no cookie-only auth), 16KB body cap on /finalize (SEC-09),
 * and clickjacking/no-store security headers (SEC-10).
 */
import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { allowedProjectsFromClaims, verifyJwtToken } from '../middleware/jwt-auth.js';
import type { RefActor } from '../../modules/memory/refs/ref-authz-guard.js';
import { RefFinalizeService } from '../../modules/memory/refs/ref-finalize-service.js';
import { RefReconcileService } from '../../modules/memory/refs/ref-reconcile-service.js';
import {
  REF_ERROR_CODES, RefOperationError,
  type FinalizeRequest, type ReconcileRequest,
} from '../../modules/memory/refs/ref-models.js';

const MAX_FINALIZE_BODY_BYTES = 16 * 1024;

type RefsEnv = { Variables: { refActor: RefActor; requestId: string } };

/** Set clickjacking / MIME / no-store headers on `/api/kb/refs/*` (SEC-10). */
function applySecurityHeaders(c: Context): void {
  c.header('X-Frame-Options', 'DENY');
  c.header('Content-Security-Policy', "frame-ancestors 'none';");
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Cache-Control', 'no-store');
}

/** Build a `RefActor` from verified JWT claims. */
function actorFromClaims(payload: Record<string, any>): RefActor {
  const perms = Array.isArray(payload.permissions) ? payload.permissions.map(String)
    : typeof payload.scope === 'string' ? payload.scope.split(/\s+/).filter(Boolean) : [];
  const roles = Array.isArray(payload.roles) ? payload.roles.map(String) : [];
  const projectIds = allowedProjectsFromClaims(payload);
  const isCiToken = payload.token_type === 'ci' || perms.includes('KB_REF_FINALIZE_CI');
  const ciAllow = Array.isArray(payload.ci_projects) ? payload.ci_projects.map(String) : projectIds;
  return {
    id: String(payload.sub ?? payload.userId ?? 'unknown'),
    permissions: perms, roles, projectIds, isCiToken, ciProjectAllowlist: ciAllow,
  };
}

/** Strict Bearer auth middleware (never falls back to ambient cookies). */
function requireBearerActor(c: Context<RefsEnv>, next: () => Promise<void>): Promise<Response | void> {
  return (async () => {
    applySecurityHeaders(c);
    const requestId = c.req.header('x-request-id') || randomUUID();
    c.set('requestId', requestId);
    const authHeader = c.req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match) {
      return c.json({ error: { code: REF_ERROR_CODES.UNAUTHORIZED, message: 'Bearer token required' } }, 401);
    }
    const verified = await verifyJwtToken(match[1].trim());
    if (!verified.valid || !verified.payload) {
      return c.json({ error: { code: REF_ERROR_CODES.UNAUTHORIZED, message: 'Invalid or expired token' } }, 401);
    }
    c.set('refActor', actorFromClaims(verified.payload));
    await next();
  })();
}

/** Map `RefOperationError` or unexpected error to HTTP JSON response. */
function handleRouteError(c: Context, err: unknown, logger: Logger, op: string): Response {
  if (err instanceof RefOperationError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status as 400);
  }
  logger.error({ err, op }, `[kb-refs] ${op} failed`);
  return c.json({ error: { code: REF_ERROR_CODES.INTERNAL_ERROR, message: 'Internal error' } }, 500);
}

/** Read and parse JSON body with optional byte limit (SEC-09). */
async function readJsonBody<T>(c: Context, maxBytes?: number): Promise<T> {
  const raw = await c.req.text();
  if (maxBytes && Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, `Request body exceeds ${maxBytes} bytes`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'Malformed JSON body');
  }
}

export interface KbRefsRouteDeps {
  db: DatabaseAdapter;
  logger: Logger;
  finalizeService?: RefFinalizeService;
}

/** Create Hono router for `/api/kb/refs/*`. */
export function createKbRefsRoutes(deps: KbRefsRouteDeps): Hono<RefsEnv> {
  const app = new Hono<RefsEnv>();
  const finalizeService = deps.finalizeService ?? new RefFinalizeService(deps.db);
  const reconcileService = new RefReconcileService(finalizeService);

  app.use('*', requireBearerActor);

  app.get('/active', async (c) => {
    try {
      const projectId = (c.req.query('projectId') ?? '').trim();
      if (!projectId) {
        throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'projectId query parameter is required');
      }
      const includeArchived = c.req.query('includeArchived') === 'true';
      const rawLimit = Number(c.req.query('limit') ?? 100);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
      const res = await finalizeService.listActive(c.get('refActor'), projectId, includeArchived, limit);
      return c.json(res, 200);
    } catch (err) {
      return handleRouteError(c, err, deps.logger, 'active');
    }
  });

  app.post('/finalize', async (c) => {
    try {
      const body = await readJsonBody<FinalizeRequest>(c, MAX_FINALIZE_BODY_BYTES);
      const idempotencyKey = c.req.header('idempotency-key') ?? body.idempotencyKey ?? null;
      const res = await finalizeService.finalize(
        c.get('refActor'), { ...body, idempotencyKey }, c.get('requestId'),
      );
      return c.json(res, 200);
    } catch (err) {
      return handleRouteError(c, err, deps.logger, 'finalize');
    }
  });

  app.post('/reconcile', async (c) => {
    try {
      const body = await readJsonBody<ReconcileRequest>(c);
      const res = await reconcileService.reconcile(c.get('refActor'), body, c.get('requestId'));
      return c.json(res, 200);
    } catch (err) {
      return handleRouteError(c, err, deps.logger, 'reconcile');
    }
  });

  return app;
}
