/**
 * SA4E-478 — admin route of the KB web ingest:
 *   POST /api/admin/kb/web-ingest  { url }   (KB_WRITE)
 * It runs the same `mem_ingest_url` tool handler as MCP (tenant scope stamped from the session + X-Project-Id),
 * so there is one governed path: allowlist, SSRF guard, masking, quarantine, audit.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { recordAudit } from '../../../admin/admin-db.js';
import type { AdminContext } from './context.js';
import type { WebIngestStatus } from '../../../modules/memory/ingest/web/models/WebIngestTypes.js';

/** Request body (protocol payload ⇒ zod). */
export const WebIngestBodySchema = z.object({ url: z.string().trim().min(1).max(2048) });

/** HTTP status per outcome (default 502 = the upstream fetch failed). */
const HTTP_STATUS: Partial<Record<WebIngestStatus, number>> = {
  INGESTED: 200, UNCHANGED: 200, INVALID_URL: 400, DISABLED: 403, DOMAIN_NOT_ALLOWED: 403, SSRF_BLOCKED: 403,
  MASS_INSERT_DETECTED: 429, TOO_LARGE: 413, TIMEOUT: 504, CONTENT_TYPE_NOT_ALLOWED: 422, EMPTY_CONTENT: 422,
  REDIRECT_LIMIT: 502, FETCH_FAILED: 502, INGEST_FAILED: 500,
};

/** Register the route on a fresh Hono app. */
export function createWebIngestRoutes(ctx: AdminContext): Hono {
  const app = new Hono();
  app.post('/api/admin/kb/web-ingest', async (c) => {
    const user = await ctx.requireAuth(c);
    if (user instanceof Response) return user;
    const perm = await ctx.requirePermission(c, user.userId, 'KB_WRITE');
    if (perm instanceof Response) return perm;
    const body = WebIngestBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'url (string) is required' }, 400);
    const handler = ctx.registry?.getToolHandlers?.().get('mem_ingest_url');
    if (!handler) return c.json({ error: 'KB module is not available' }, 503);
    const projectId = ctx.getRequestProjectId(c);
    const res = await handler({
      url: body.data.url, actor: user.username,
      _projectContext: { userId: user.userId, projectId }, __userId: user.userId, __projectId: projectId,
    });
    const result = JSON.parse(String(res?.content?.[0]?.text ?? '{}')) as { status?: WebIngestStatus };
    await recordAudit(user.userId, user.username, 'WEB_INGEST', 'kb', String(result.status ?? 'UNKNOWN'));
    return c.json(result, (HTTP_STATUS[result.status as WebIngestStatus] ?? 500) as 200);
  });
  return app;
}
