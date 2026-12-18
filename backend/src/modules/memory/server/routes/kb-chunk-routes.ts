/**
 * The chunk-store HTTP routes — SA4E-460 / C2 (FSD §3.6.6, §3.6.7).
 *
 *   GET /api/v1/kb/chunk/stats   — the chunk / vector / quarantine counters
 *   GET /api/v1/kb/chunk/health  — the schema + cardinality + model verdict
 *
 * NON-EXPOSURE (Wave 1 / H6): the routes are READ ONLY and they never reach
 * the chunk-vector READ path — no `VectorSearchService`, no ANN query, no
 * similarity search. The counters are plain COUNT statements.
 */
import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { jwtAuth } from '../../../../server/middleware/jwt-auth.js';
import { buildChunkHealth, buildChunkStats } from './kb-chunk-stats.js';
import { boundedNumber, resolveProjectScope, type KbChunkEnv } from './kb-route-scope.js';

/** Create the chunk-store routes. */
export function createKbChunkRoutes(db: DatabaseAdapter, logger: Logger): Hono<KbChunkEnv> {
  const api = new Hono<KbChunkEnv>();
  api.use('*', jwtAuth);
  api.get('/kb/chunk/stats', (c) => chunkStats(c, db, logger));
  api.get('/kb/chunk/health', (c) => chunkHealth(c, db, logger));
  return api;
}

/** The counters of the chunk store (FSD §3.6.6). */
async function chunkStats(c: Context<KbChunkEnv>, db: DatabaseAdapter, logger: Logger): Promise<Response> {
  const scope = resolveProjectScope(c, c.req.query('project_id'));
  if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
  try {
    // The payload is a fixed counter set (no rows) — `limit` is parsed and
    // bounded for contract compatibility, it does not paginate anything.
    boundedNumber(c.req.query('limit'), 100, 1000);
    const data = await buildChunkStats(db, scope.projectId);
    return c.json({ data, error: null });
  } catch (err: any) {
    logger.error({ err }, '[KbChunk] stats failed');
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The chunk counters could not be computed.' } }, 500);
  }
}

/** The health verdict of the chunk store (FSD §3.6.7) — 503 on a drift. */
async function chunkHealth(c: Context<KbChunkEnv>, db: DatabaseAdapter, logger: Logger): Promise<Response> {
  try {
    const health = await buildChunkHealth(db);
    const { httpStatus, ...data } = health;
    return c.json({ data, error: null }, httpStatus);
  } catch (err: any) {
    logger.error({ err }, '[KbChunk] health failed');
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The chunk health could not be computed.' } }, 500);
  }
}
