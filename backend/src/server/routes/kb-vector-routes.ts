/**
 * KB vector store routes — SA4E-467 (TDD §6.1, §6.2) + SA4E-460 (C2).
 *
 *   GET /api/v1/kb/vector/stats   — the operational counters of the store
 *   GET /api/v1/kb/vector/health  — the cheap liveness probe of the ANN path
 *
 * Both routes require JWT auth (the KB API family convention) and answer with
 * the repo's `{ data, error }` envelope.
 *
 * The endpoints are READ-ONLY: the legacy-text-drift metric is NEVER computed
 * here (it would re-embed 2,010 rows on every call) — the stored artefact of
 * the verification run is served instead.
 *
 * SA4E-460 (C2): both payloads gain the chunk schema verdict and the chunk
 * counters. A schema DRIFT answers HTTP 503 — the health verdict is the
 * payload, the envelope's `error` stays null.
 */

import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { jwtAuth } from '../middleware/jwt-auth.js';
import { buildHealth, buildStats } from './kb-vector-stats.js';
import { buildVectorC2Extension } from './kb-vector-c2.js';

/** The Hono environment of the routes (the JWT binds the project context). */
type VectorEnv = { Variables: { projectContext: any } };

/** Create the KB vector routes. */
export function createKbVectorRoutes(db: DatabaseAdapter, logger: Logger): Hono<VectorEnv> {
  const api = new Hono<VectorEnv>();
  api.use('*', jwtAuth);
  api.get('/kb/vector/stats', (c) => vectorStats(c, db, logger));
  api.get('/kb/vector/health', (c) => vectorHealth(c, db, logger));
  return api;
}

/** The counters of the vector store + the C2 chunk counters (FSD §3.6.4). */
async function vectorStats(c: Context<VectorEnv>, db: DatabaseAdapter, logger: Logger): Promise<Response> {
  try {
    const c2 = await buildVectorC2Extension(db);
    return c.json({ data: { ...(await buildStats(db)), schema: c2.schema, chunk: c2.chunk }, error: null });
  } catch (err: any) {
    logger.error({ err }, '[KbVector] stats failed');
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
  }
}

/** The ANN liveness probe + the C2 verdict (FSD §3.6.5) — 503 on a drift. */
async function vectorHealth(c: Context<VectorEnv>, db: DatabaseAdapter, logger: Logger): Promise<Response> {
  try {
    const payload = await buildHealth(db, logger);
    const c2 = await buildVectorC2Extension(db);
    const status = c2.httpStatus === 503 ? 503 : 200;
    const healthy = c2.status === 'healthy' && payload.annAvailable !== false;
    return c.json({
      data: { ...payload, status: healthy ? 'healthy' : 'unhealthy', schema: c2.schema, chunk: c2.chunk },
      error: null,
    }, status);
  } catch (err: any) {
    logger.error({ err }, '[KbVector] health failed');
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
  }
}

/** The health payload builder (TDD §6.2) — re-exported for the callers. */
export { buildHealth };
