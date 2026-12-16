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
import { HNSW_INDEX_NAME } from '../../modules/memory/vector/vector-store.js';
import { buildStats } from './kb-vector-stats.js';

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

/** The health payload (TDD §6.2) — a diagnostic, never an outage. */
export async function buildHealth(db: DatabaseAdapter, logger: Logger): Promise<Record<string, unknown>> {
  const notes: string[] = [];
  if (db.getEngine() !== 'postgresql') {
    notes.push('the engine is not PostgreSQL — the ANN path is unavailable, the exact scan is used');
    return { annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const ext = await db.getAsync<{ extversion: string }>(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  if (!ext?.extversion) {
    notes.push('the pgvector extension is missing — the ANN path is unavailable');
    return { annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const index = await db.getAsync<{ indexdef: string }>(
    'SELECT indexdef FROM pg_indexes WHERE schemaname = ? AND indexname = ?',
    ['public', HNSW_INDEX_NAME]);
  if (!index?.indexdef) {
    notes.push(`the ${HNSW_INDEX_NAME} index is missing — the ANN path is unavailable`);
    return { annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const sample = await db.getAsync<{ embedding: string }>(
    'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (!sample?.embedding) {
    notes.push('no vector row carries a pgvector embedding — the ANN path has nothing to scan');
    return { annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const started = Date.now();
  try {
    await db.allAsync(
      `SELECT v.entry_id FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384
        ORDER BY v.embedding <=> ?::vector LIMIT 10`,
      [sample.embedding],
    );
  } catch (err) {
    logger.warn({ err }, '[KbVector] the ANN probe failed');
    notes.push('the ANN probe failed — the exact scan is used');
    return { annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  return { annAvailable: true, mode: 'ann', probeLatencyMs: Date.now() - started, notes };
}
