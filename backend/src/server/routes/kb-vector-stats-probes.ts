/**
 * The engine probes behind the KB vector stats/health payloads — SA4E-467 (TDD §6.1, §6.2).
 * Split out of `kb-vector-stats.ts` (20-line function / 200-line file gates).
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { HNSW_INDEX_NAME } from '../../modules/memory/vector/vector-store.js';
/** The pgvector extension version (PostgreSQL only); null when absent or on another engine. */
export async function readPgvectorVersion(db: DatabaseAdapter): Promise<string | null> {
  if (db.getEngine() !== 'postgresql') return null;
  const row = await db.getAsync<{ extversion: string }>(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  return row?.extversion ?? null;
}
/** The HNSW index definition (PostgreSQL only); null when absent or on another engine. */
export async function readAnnIndexDef(db: DatabaseAdapter): Promise<string | null> {
  if (db.getEngine() !== 'postgresql') return null;
  const row = await db.getAsync<{ indexdef: string }>(
    'SELECT indexdef FROM pg_indexes WHERE schemaname = ? AND indexname = ?',
    ['public', HNSW_INDEX_NAME]);
  return row?.indexdef ?? null;
}
/** The row counters of `knowledge_vectors`, adapted to the measured schema. */
export async function readVectorAggregates(
  db: DatabaseAdapter, hasEmbeddingColumn: boolean,
): Promise<Record<string, number | string> | undefined> {
  // The ANN source: the pgvector column on PostgreSQL, the BLOB on SQLite.
  const searchableExpr = hasEmbeddingColumn ? 'embedding IS NOT NULL' : 'vector IS NOT NULL';
  // A hash vector must never reach the ONNX column — without the column the
  // count is structurally 0 (the BLOB is not the ONNX space).
  const hashInOnnxExpr = hasEmbeddingColumn
    ? "backend_kind = 'hash' AND embedding IS NOT NULL"
    : '1 = 0';
  return db.getAsync<Record<string, number | string>>(
    `SELECT COUNT(*) AS total_rows,
            COUNT(CASE WHEN ${searchableExpr} THEN 1 END) AS with_embedding,
            COUNT(CASE WHEN vector IS NOT NULL THEN 1 END) AS with_bytea,
            COUNT(CASE WHEN needs_reindex = TRUE THEN 1 END) AS stale,
            COUNT(DISTINCT CASE WHEN ${searchableExpr} THEN model END) AS distinct_models,
            COUNT(CASE WHEN ${hashInOnnxExpr} THEN 1 END) AS hash_in_onnx
       FROM knowledge_vectors`,
  );
}
/** The outcome of the ANN liveness probe: the latency, or the note saying why it is unavailable. */
export type AnnProbeOutcome = { latencyMs: number } | { note: string };
/** Probe the ANN path step by step; the first missing prerequisite is the (non-silent) note. */
export async function probeAnnPath(db: DatabaseAdapter, logger: Logger): Promise<AnnProbeOutcome> {
  if (db.getEngine() !== 'postgresql') {
    return { note: 'the engine is not PostgreSQL — the ANN path is unavailable, the exact scan is used' };
  }
  if (!(await readPgvectorVersion(db))) {
    return { note: 'the pgvector extension is missing — the ANN path is unavailable' };
  }
  if (!(await readAnnIndexDef(db))) {
    return { note: `the ${HNSW_INDEX_NAME} index is missing — the ANN path is unavailable` };
  }
  const sample = await db.getAsync<{ embedding: string }>(
    'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (!sample?.embedding) {
    return { note: 'no vector row carries a pgvector embedding — the ANN path has nothing to scan' };
  }
  return runAnnProbeQuery(db, logger, sample.embedding);
}
/** Run one top-10 ANN query and time it; a failure is logged and reported as a note. */
async function runAnnProbeQuery(db: DatabaseAdapter, logger: Logger, embedding: string): Promise<AnnProbeOutcome> {
  const started = Date.now();
  try {
    await db.allAsync(
      `SELECT v.entry_id FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384
        ORDER BY v.embedding <=> ?::vector LIMIT 10`,
      [embedding],
    );
  } catch (err) {
    logger.warn({ err }, '[KbVector] the ANN probe failed');
    return { note: 'the ANN probe failed — the exact scan is used' };
  }
  return { latencyMs: Date.now() - started };
}
