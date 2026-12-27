/**
 * The C2 verdict of the chunk schema for the KB vector routes (SA4E-460).
 *
 * The 467 vector routes gain the chunk schema verdict — produced by the SAME
 * reconciler the deploy gate uses, so the route and the CLI can never disagree.
 *
 * A DRIFT (`FAIL` — the live schema differs from the ledger) answers HTTP 503
 * (FSD §3.6.5). An `ABSENT` schema is NOT a mismatch: the chunk feature is
 * simply not installed on that database.
 *
 * READ ONLY: two SELECTs, no mutation, no transaction.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { isMissingTableError } from '../../database/errors/missing-relation.js';
import { ChunkSchemaReconciler } from '../../modules/memory/migrations/chunk/ChunkSchemaReconciler.js';
import { createAdapterSchemaReader, toChunkMigrationEngine } from '../../modules/memory/migrations/chunk/ChunkSchemaReader.js';

/** The C2 verdict of the live chunk schema. */
export interface VectorSchemaVerdict {
  ledger_version: number | null;
  live_version: number | null;
  reconciled: boolean;
  verdict: 'PASS' | 'FAIL' | 'ABSENT';
  reason_code: string | null;
}

/** The chunk counters of the store (FSD §3.6.4). */
export interface VectorChunkCounters {
  chunk_rows: number;
  chunk_vectors: number;
  chunk_dimension_mismatches: number;
  chunk_distinct_models: number;
  quarantined_chunks: number;
}

/** The C2 extension of the vector payloads. */
export interface VectorC2Extension {
  schema: VectorSchemaVerdict;
  chunk: VectorChunkCounters;
  status: 'healthy' | 'unhealthy';
  httpStatus: 200 | 503;
}

/** The corpus-wide chunk counters. */
const CHUNK_SQL = `
SELECT
  (SELECT count(*) FROM knowledge_chunk) AS chunk_rows,
  (SELECT count(*) FROM knowledge_chunk_vector) AS chunk_vectors,
  (SELECT count(*) FROM knowledge_chunk_vector WHERE dimensions <> 384) AS chunk_dimension_mismatches,
  (SELECT count(DISTINCT model) FROM knowledge_chunk_vector) AS chunk_distinct_models,
  (SELECT count(*) FROM knowledge_chunk WHERE quarantine_state = 'quarantined') AS quarantined_chunks`;

/** Measure the C2 verdict + the chunk counters — READ ONLY. */
export async function buildVectorC2Extension(db: DatabaseAdapter): Promise<VectorC2Extension> {
  const reconciler = new ChunkSchemaReconciler(
    createAdapterSchemaReader(db), toChunkMigrationEngine(db.getEngine()),
  );
  const result = await reconciler.reconcile();
  const schema: VectorSchemaVerdict = {
    ledger_version: result.ledgerVersion,
    live_version: result.liveVersion,
    reconciled: result.reconciled,
    verdict: result.verdict,
    reason_code: result.reasonCode,
  };
  const drift = schema.verdict === 'FAIL';
  return {
    schema,
    chunk: await readChunkCounters(db),
    status: drift ? 'unhealthy' : 'healthy',
    httpStatus: drift ? 503 : 200,
  };
}

/** One counter row; ONLY a missing table yields null (zeroes) — any other database error propagates. */
async function readOptionalRow(db: DatabaseAdapter, sql: string): Promise<Record<string, unknown> | null> {
  try {
    return (await db.getAsync<Record<string, unknown>>(sql)) ?? null;
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
    return null;
  }
}
/** The chunk counters — a missing chunk table yields zeroes, not an error. */
async function readChunkCounters(db: DatabaseAdapter): Promise<VectorChunkCounters> {
  const row = await readOptionalRow(db, CHUNK_SQL);
  return {
    chunk_rows: count(row?.chunk_rows),
    chunk_vectors: count(row?.chunk_vectors),
    chunk_dimension_mismatches: count(row?.chunk_dimension_mismatches),
    chunk_distinct_models: count(row?.chunk_distinct_models),
    quarantined_chunks: count(row?.quarantined_chunks),
  };
}

/** The integer value of a count column. */
function count(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
