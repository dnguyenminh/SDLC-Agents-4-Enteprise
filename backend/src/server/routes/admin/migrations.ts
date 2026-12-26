/**
 * SA4E-479 FEAT-003 — the Migrations console routes (TDD checklist item 8), mounted under
 * `/api/admin/migrations`. Every route: Bearer auth + RBAC_MANAGE; mutating routes additionally
 * require the action header, a matching Origin and no impersonation, and are rate limited
 * (30/min/user). Handlers stay tiny: parse -> service -> map; errors go through the ONE
 * ConsoleError table; every response carries `Cache-Control: no-store`.
 */
import { Hono } from 'hono';
import type { AdminContext } from './context.js';
import type { ConsoleUser } from './migrations-auth.js';
import { mutationGuard, requireConsoleAdmin } from './migrations-auth.js';
import { deleteBackupRoute, getBackupResponse, hashBackupFileRoute, recordBackupRoute, triggerBackupRoute } from './migrations-handlers-backup.js';
import { applyMigration } from './migrations-handlers-apply.js';
import { cancelJob, getJobResponse, jobEvents } from './migrations-handlers-jobs.js';
import { verifyAuditChain } from '../../../modules/memory/migrations/console/audit/verifyAuditChain.js';
import { adminAuditSink } from '../../../modules/memory/migrations/console/audit/adminAuditSink.js';
import { listResponse } from './migrations-handlers-list.js';
import { planMigration, verifyMigration } from './migrations-handlers-plan.js';
import { MigrationRateLimiter } from './migrations-rate-limit.js';
import { jsonResponse, toErrorResponse } from './migrations-errors.js';
import { createMigrationServices, type MigrationConsoleServices } from './migrations-services.js';

/** A route body: the authenticated user plus the Hono context. */
type RouteRun = (c: any, user: ConsoleUser) => Promise<Response>;

/** `Cache-Control: no-store` on every response of these routes (TDD 11). */
async function noStore(c: { res: Response }, next: () => Promise<void>): Promise<void> {
  await next();
  if (c.res.headers.get('Cache-Control') !== 'no-store') {
    const headers = new Headers(c.res.headers);
    headers.set('Cache-Control', 'no-store');
    c.res = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });
  }
}

/** CSRF header + Origin + impersonation check, then the rate limit (mutating routes only). */
function mutatingDenial(c: any, user: ConsoleUser, limiter: MigrationRateLimiter): Response | null {
  return mutationGuard(c, user) ?? (limiter.allow(user.userId) ? null : limiter.refusal(user.userId));
}

/**
 * The route wrapper factory: auth (+ RBAC), then — for mutating routes — the CSRF/Origin/
 * impersonation guard and the rate limit; every thrown error maps through the ONE table.
 */
function routeGuard(ctx: AdminContext, limiter: MigrationRateLimiter | null) {
  return (run: RouteRun) => async (c: any): Promise<Response> => {
    try {
      const auth = await requireConsoleAdmin(ctx, c);
      if (auth instanceof Response) return auth;
      const denial = limiter ? mutatingDenial(c, auth.user, limiter) : null;
      if (denial) return denial;
      return await run(c, auth.user);
    } catch (err) {
      return toErrorResponse(err, ctx.logger);
    }
  };
}

/** The read routes (any admin may read job status & verify the audit chain). */
function registerReadRoutes(app: Hono, ctx: AdminContext, svc: MigrationConsoleServices): void {
  const read = routeGuard(ctx, null);
  app.get('/api/admin/migrations', read(async () => listResponse(svc)));
  app.get('/api/admin/migrations/backup', read(async () => getBackupResponse(svc)));
  app.get('/api/admin/migrations/audit/verify', read(async () => {
    const rows = adminAuditSink.listEntries ? await adminAuditSink.listEntries() : [];
    return jsonResponse(verifyAuditChain(rows));
  }));
  app.get('/api/admin/migrations/jobs/:jobId', read(async (c) => getJobResponse(c, svc)));
  app.get('/api/admin/migrations/jobs/:jobId/events', read(async (c) => jobEvents(c, svc)));
}

/** The eight mutating routes (action header + Origin + no impersonation + rate limit). */
function registerWriteRoutes(app: Hono, ctx: AdminContext, svc: MigrationConsoleServices): void {
  const write = routeGuard(ctx, new MigrationRateLimiter());
  const pid = (c: any): string => ctx.getRequestProjectId(c);
  app.post('/api/admin/migrations/backup/trigger', write(async (c, u) => triggerBackupRoute(c, svc, u)));
  app.post('/api/admin/migrations/backup/hash', write(async (c) => hashBackupFileRoute(c, svc)));
  app.post('/api/admin/migrations/backup/record', write(async (c, u) => recordBackupRoute(c, svc, u)));
  app.delete('/api/admin/migrations/backup/:backupId', write(async (c, u) => deleteBackupRoute(c, svc, u)));
  app.post('/api/admin/migrations/jobs/:jobId/cancel', write(async (c, u) => cancelJob(c, svc, u)));
  app.post('/api/admin/migrations/:id/plan', write(async (c, u) => planMigration(c, svc, u, 'apply', pid(c))));
  app.post('/api/admin/migrations/:id/verify', write(async (c, u) => verifyMigration(c, svc, u, pid(c))));
  app.post('/api/admin/migrations/:id/apply', write(async (c, u) => applyMigration(c, ctx.logger, svc, u, 'apply', pid(c))));
  app.post('/api/admin/migrations/:id/rollback/plan', write(async (c, u) => planMigration(c, svc, u, 'rollback', pid(c))));
  app.post('/api/admin/migrations/:id/rollback/apply', write(async (c, u) => applyMigration(c, ctx.logger, svc, u, 'rollback', pid(c))));
}

/**
 * Build the Migrations routes. `services` is injectable for tests; production mounts with the
 * default wiring over the admin database adapter.
 */
export function createMigrationRoutes(ctx: AdminContext, services?: MigrationConsoleServices): Hono {
  const app = new Hono();
  const svc = services ?? createMigrationServices({ logger: ctx.logger });
  app.use('/api/admin/migrations', noStore);
  app.use('/api/admin/migrations/*', noStore);
  registerReadRoutes(app, ctx, svc);
  registerWriteRoutes(app, ctx, svc);
  return app;
}