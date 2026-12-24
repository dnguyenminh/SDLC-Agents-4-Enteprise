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
import { probeAnnPath, readAnnIndexDef, readPgvectorVersion, readVectorAggregates } from './kb-vector-stats-probes.js';

/** The stats payload (TDD §6.1). */
export async function buildStats(db: DatabaseAdapter): Promise<Record<string, unknown>> {
  const engine = db.getEngine();
  const hasEmbeddingColumn = await hasColumn(db, 'knowledge_vectors', 'embedding');
  const hasLegacyVector = await hasColumn(db, 'knowledge_entries', 'vector');
  const pgvector = await readPgvectorVersion(db);
  const index = await readAnnIndexDef(db);
  const vectors = await readVectorAggregates(db, hasEmbeddingColumn);
  const legacyPool = await buildLegacyPool(db, hasLegacyVector);
  return {
    engine,
    pgvector: { installed: Boolean(pgvector), extversion: pgvector },
    annIndex: buildAnnIndexSection(Boolean(index)),
    vectors: await buildVectorsSection(db, vectors),
    legacyPool,
    // The searchable corpus lives in exactly ONE vector space (TDD §6.1 / V-9):
    // the quarantined rows hold no embedding and are therefore excluded.
    distinctModels: Number(vectors?.distinct_models ?? 0),
    hashRowsInOnnxColumn: Number(vectors?.hash_in_onnx ?? 0),
    legacyTextDrift: readDriftArtefact(),
    measuredAt: new Date().toISOString(),
  };
}
/** The static description of the ANN index + whether it is present. */
function buildAnnIndexSection(present: boolean): Record<string, unknown> {
  return {
    type: 'hnsw',
    name: HNSW_INDEX_NAME,
    present,
    opclass: 'vector_cosine_ops',
    parameters: { m: 16, ef_construction: 64 },
  };
}
/**
 * The `vectors` section. N6: `legacyPool.skippedByReason` is keyed by the SKIP
 * REASON (the migration artefact) — the provenance vocabulary stays in
 * `vectors.byProvenanceSource`.
 */
async function buildVectorsSection(
  db: DatabaseAdapter, vectors: Record<string, number | string> | undefined,
): Promise<Record<string, unknown>> {
  return {
    totalRows: Number(vectors?.total_rows ?? 0),
    withEmbedding: Number(vectors?.with_embedding ?? 0),
    withBytea: Number(vectors?.with_bytea ?? 0),
    staleNeedsReindex: Number(vectors?.stale ?? 0),
    byModel: await groupCount(db, 'model'),
    byBackendKind: await groupCount(db, 'backend_kind'),
    byProvenanceSource: await groupCount(db, 'provenance_source'),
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
  const counters = healthCounters(metrics);
  const probe = await probeAnnPath(db, logger);
  if ('note' in probe) {
    return { ...counters, annAvailable: false, mode: 'exact_scan_fallback', probeLatencyMs: null, notes: [probe.note] };
  }
  return { ...counters, annAvailable: true, mode: 'ann', probeLatencyMs: probe.latencyMs, notes: [] as string[] };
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
