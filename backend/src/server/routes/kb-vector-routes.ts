/**
 * KB vector store routes — SA4E-467 (TDD §6.1, §6.2).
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
 */

import { Hono } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { jwtAuth } from '../middleware/jwt-auth.js';
import { buildHealth, buildStats } from './kb-vector-stats.js';

/** The Hono environment of the routes (the JWT binds the project context). */
type VectorEnv = { Variables: { projectContext: any } };

/** Create the KB vector routes. */
export function createKbVectorRoutes(db: DatabaseAdapter, logger: Logger): Hono<VectorEnv> {
  const api = new Hono<VectorEnv>();
  api.use('*', jwtAuth);

  api.get('/kb/vector/stats', async (c) => {
    try {
      return c.json({ data: await buildStats(db), error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbVector] stats failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
    }
  });

  api.get('/kb/vector/health', async (c) => {
    try {
      return c.json({ data: await buildHealth(db, logger), error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbVector] health failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: err.message } }, 500);
    }
  });

  return api;
}

/** The health payload builder (TDD §6.2) — re-exported for the callers. */
export { buildHealth };
