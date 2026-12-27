/**
 * SA4E-474 — admin routes of the self-learning loop (AC-H.3, AC-H.6):
 *   GET  /api/admin/kb/self-learning/stats                 the four counters
 *   GET  /api/admin/kb/self-learning/queue                 PENDING candidates of kb_promotion_queue
 *   POST /api/admin/kb/self-learning/queue/:entryId/review approve (scope USER->PROJECT) / reject (+cooldown)
 * The queue is the real `kb_promotion_queue` (ScopePromotionService), not an in-memory list.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import { ScopePromotionService } from '../../../modules/memory/promotion/service.js';
import { getSelfLearningStats } from '../../../modules/memory/self-learning/SelfLearningStats.js';
import type { AdminContext } from './context.js';

/** Review request body (zod: protocol payload). */
export const ReviewBodySchema = z.object({
  action: z.enum(['approve', 'reject']),
  comment: z.string().trim().min(1).max(500),
  cooldownDays: z.number().int().min(1).max(365).optional(),
});

const service = (ctx: AdminContext) => new ScopePromotionService(getDbAdapter(), ctx.logger);

/** GET stats: the four counters (KB_READ). */
function registerStats(app: Hono, ctx: AdminContext): void {
  app.get('/api/admin/kb/self-learning/stats', async (c) => {
    const user = await ctx.requireAuth(c);
    if (user instanceof Response) return user;
    const perm = await ctx.requirePermission(c, user.userId, 'KB_READ');
    if (perm instanceof Response) return perm;
    c.header('Cache-Control', 'no-store');
    return c.json({ stats: await getSelfLearningStats(getDbAdapter()) });
  });
}

/** GET queue: PENDING candidates (KB_PROMOTE). */
function registerQueue(app: Hono, ctx: AdminContext): void {
  app.get('/api/admin/kb/self-learning/queue', async (c) => {
    const user = await ctx.requireAuth(c);
    if (user instanceof Response) return user;
    const perm = await ctx.requirePermission(c, user.userId, 'KB_PROMOTE');
    if (perm instanceof Response) return perm;
    const svc = service(ctx);
    await svc.ensurePromotionQueueTable();
    return c.json({ candidates: await svc.listPending(50) });
  });
}

/** POST review: approve / reject a candidate (KB_PROMOTE), audited. */
function registerReview(app: Hono, ctx: AdminContext): void {
  app.post('/api/admin/kb/self-learning/queue/:entryId/review', async (c) => {
    const user = await ctx.requireAuth(c);
    if (user instanceof Response) return user;
    const perm = await ctx.requirePermission(c, user.userId, 'KB_PROMOTE');
    if (perm instanceof Response) return perm;
    const entryId = Number(c.req.param('entryId'));
    const body = ReviewBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isInteger(entryId) || !body.success) return c.json({ error: 'invalid review request' }, 400);
    const { action, comment, cooldownDays } = body.data;
    const svc = service(ctx);
    const done = action === 'approve'
      ? await svc.approve(entryId, user.username, comment)
      : await svc.reject(entryId, user.username, comment, cooldownDays);
    if (!done) return c.json({ error: 'no PENDING candidate for this entry' }, 404);
    await recordAudit(user.userId, user.username, action === 'approve' ? 'APPROVE_PROMOTION' : 'REJECT_PROMOTION', 'kb', String(entryId));
    return c.json({ success: true, entryId, status: action === 'approve' ? 'APPROVED' : 'REJECTED' });
  });
}

export function createSelfLearningRoutes(ctx: AdminContext): Hono {
  const app = new Hono();
  registerStats(app, ctx);
  registerQueue(app, ctx);
  registerReview(app, ctx);
  return app;
}
