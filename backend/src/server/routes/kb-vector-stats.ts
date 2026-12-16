/**
 * The operational payloads of the KB vector store — SA4E-467 (TDD §6.1, §6.2).
 *
 *   buildStats  — the counters of the store (engine-aware, §6.1)
 *   buildHealth — the liveness probe of the ANN path + the read-path
 *                 degradation counters (§6.2)
 *
 * ENGINE PARITY: the `embedding` column is PostgreSQL-only (TDD §4.4 D-3) —
 * SQLite keeps the BLOB `vector` column as its ANN source. The SQL therefore
 * adapts to the measured schema instead of assuming pgvector.
 */

import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { HNSW_INDEX_NAME } from '../../modules/memory/vector/vector-store.js';
import {
  vectorRuntimeMetrics,
  type VectorRuntimeMetrics,
} from '../../modules/memory/vector/ann-circuit-breaker.js';
import { readDriftArtefact } from './kb-vector-drift-artefact.js';
import { buildLegacyPool } from './kb-vector-legacy-pool.js';
import { groupCount, hasColumn } from './kb-vector-schema-probe.js';

/** The stats payload (TDD §6.1). */
export async function buildStats(db: DatabaseAdapter): Promise<Record<string, unknown>> {
  const engine = db.getEngine();
  const isPostgres = engine === 'postgresql';
  const hasEmbeddingColumn = await hasColumn(db, 'knowledge_vectors', 'embedding');
  const hasLegacyVector = await hasColumn(db, 'knowledge_entries', 'vector');
  const pgvector = isPostgres
    ? await db.getAsync<{ extversion: string }>(
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'")
    : undefined;
  const index = isPostgres
    ? await db.getAsync<{ indexdef: string }>(
      'SELECT indexdef FROM pg_indexes WHERE schemaname = ? AND indexname = ?',
      ['public', HNSW_INDEX_NAME])
    : undefined;

  // The ANN source: the pgvector column on PostgreSQL, the BLOB on SQLite.
  const searchableExpr = hasEmbeddingColumn ? 'embedding IS NOT NULL' : 'vector IS NOT NULL';
  // A hash vector must never reach the ONNX column — without the column the
  // count is structurally 0 (the BLOB is not the ONNX space).
  const hashInOnnxExpr = hasEmbeddingColumn
    ? "backend_kind = 'hash' AND embedding IS NOT NULL"
    : '1 = 0';

  const vectors = await db.getAsync<Record<string, number | string>>(
    `SELECT COUNT(*) AS total_rows,
            COUNT(CASE WHEN ${searchableExpr} THEN 1 END) AS with_embedding,
            COUNT(CASE WHEN vector IS NOT NULL THEN 1 END) AS with_bytea,
            COUNT(CASE WHEN needs_reindex = TRUE THEN 1 END) AS stale,
            COUNT(DISTINCT CASE WHEN ${searchableExpr} THEN model END) AS distinct_models,
            COUNT(CASE WHEN ${hashInOnnxExpr} THEN 1 END) AS hash_in_onnx
       FROM knowledge_vectors`,
  );
  const byModel = await groupCount(db, 'model');
  const byBackendKind = await groupCount(db, 'backend_kind');
  const byProvenanceSource = await groupCount(db, 'provenance_source');
  // N6: `legacyPool.skippedByReason` is keyed by the SKIP REASON (the
  // migration artefact) — the provenance vocabulary stays in
  // `vectors.byProvenanceSource`.
  const legacyPool = await buildLegacyPool(db, hasLegacyVector);

  return {
    engine,
    pgvector: { installed: Boolean(pgvector?.extversion), extversion: pgvector?.extversion ?? null },
    annIndex: {
      type: 'hnsw',
      name: HNSW_INDEX_NAME,
      present: Boolean(index?.indexdef),
      opclass: 'vector_cosine_ops',
      parameters: { m: 16, ef_construction: 64 },
    },
    vectors: {
      totalRows: Number(vectors?.total_rows ?? 0),
      withEmbedding: Number(vectors?.with_embedding ?? 0),
      withBytea: Number(vectors?.with_bytea ?? 0),
      staleNeedsReindex: Number(vectors?.stale ?? 0),
      byModel,
      byBackendKind,
      byProvenanceSource,
    },
    legacyPool,
    // The searchable corpus lives in exactly ONE vector space (TDD §6.1 / V-9):
    // the quarantined rows hold no embedding and are therefore excluded.
    distinctModels: Number(vectors?.distinct_models ?? 0),
    hashRowsInOnnxColumn: Number(vectors?.hash_in_onnx ?? 0),
    legacyTextDrift: readDriftArtefact(),
    measuredAt: new Date().toISOString(),
  };
}

/**
 * The health payload (TDD §6.2) — a diagnostic, never an outage.
 *
 * Beside the liveness snapshot the payload exposes the DEGRADATION counters
 * of the read path (`degraded_total`, `skipped.*`) and the state of the ANN
 * circuit breaker: a boolean `annAvailable` is only a snapshot, the counters
 * show the RATE of the degradation.
 */
export async function buildHealth(
  db: DatabaseAdapter,
  logger: Logger,
  metrics: VectorRuntimeMetrics = vectorRuntimeMetrics,
): Promise<Record<string, unknown>> {
  const notes: string[] = [];
  const counters = healthCounters(metrics);
  if (db.getEngine() !== 'postgresql') {
    notes.push('the engine is not PostgreSQL — the ANN path is unavailable, the exact scan is used');
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const ext = await db.getAsync<{ extversion: string }>(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'");
  if (!ext?.extversion) {
    notes.push('the pgvector extension is missing — the ANN path is unavailable');
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const index = await db.getAsync<{ indexdef: string }>(
    'SELECT indexdef FROM pg_indexes WHERE schemaname = ? AND indexname = ?',
    ['public', HNSW_INDEX_NAME]);
  if (!index?.indexdef) {
    notes.push(`the ${HNSW_INDEX_NAME} index is missing — the ANN path is unavailable`);
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  const sample = await db.getAsync<{ embedding: string }>(
    'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (!sample?.embedding) {
    notes.push('no vector row carries a pgvector embedding — the ANN path has nothing to scan');
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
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
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes };
  }
  return { ...counters, annAvailable: true, mode: 'ann', probeLatencyMs: Date.now() - started, notes };
}

/** The degradation counters + the breaker state of the read path (TDD §6.2). */
function healthCounters(metrics: VectorRuntimeMetrics): Record<string, unknown> {
  const snapshot = metrics.snapshot();
  return {
    degraded_total: snapshot.degradedTotal,
    breaker: snapshot.breaker,
    skipped: {
      undecodable: snapshot.skipped.undecodable,
      dimension_mismatch: snapshot.skipped.dimension_mismatch,
      model_mismatch: snapshot.skipped.model_mismatch,
    },
  };
}
/** The group-by counts of one column. */
export { groupCount, hasColumn } from './kb-vector-schema-probe.js';
