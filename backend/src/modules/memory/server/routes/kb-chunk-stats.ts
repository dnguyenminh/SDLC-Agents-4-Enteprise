/**
 * The chunk-store counters + the chunk health verdict (SA4E-460 / C2).
 *
 * READ ONLY: every statement is a SELECT. The schema verdict is produced by
 * the SAME reconciler the deploy gate uses, so the route and the CLI can never
 * disagree about the state of the schema.
 *
 * NON-EXPOSURE (Wave 1 / H6): no ANN query and no similarity search — the
 * counters are plain COUNT statements over the chunk tables. The route never
 * reaches the chunk-vector READ path.
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { isMissingTableError } from '../../../../database/errors/missing-relation.js';
import { ChunkSchemaReconciler } from '../../migrations/chunk/ChunkSchemaReconciler.js';
import { createAdapterSchemaReader, toChunkMigrationEngine } from '../../migrations/chunk/ChunkSchemaReader.js';
import { ChunkModelSpaceGuard } from '../../vector/chunk/ChunkModelSpaceGuard.js';
import { getEmbeddingAvailability, type EmbeddingAvailability } from '../../embedding/embedding-availability.js';
import { scanBootPath } from './kb-boot-scan.js';

/** The FSD-shaped schema verdict. */
export interface ChunkSchemaVerdict {
  ledger_version: number | null;
  live_version: number | null;
  reconciled: boolean;
  verdict: 'PASS' | 'FAIL' | 'ABSENT';
  reason_code: string | null;
}

/** The counters of one project (FSD §3.6.6). */
export interface ChunkStats {
  project_id: string;
  chunks: number;
  chunk_vectors: number;
  entries_with_chunks: number;
  distinct_models: number;
  dimension_mismatches: number;
  needs_reindex: number;
  quarantined: number;
  blocked: number;
  missing_metadata_fields: number;
  orphan_vectors: number;
}

/** The health payload (FSD §3.6.7). */
export interface ChunkHealth {
  status: 'healthy' | 'unhealthy';
  schema: ChunkSchemaVerdict;
  checks: Record<string, boolean>;
  counters: Record<string, number>;
  embedding: EmbeddingAvailability;
  httpStatus: 200 | 503;
}

/** The project-scoped counters (FSD §3.6.6). */
const STATS_SQL = `
SELECT
  (SELECT count(*) FROM knowledge_chunk WHERE project_id = ?) AS chunks,
  (SELECT count(*) FROM knowledge_chunk_vector v JOIN knowledge_chunk c ON c.id = v.chunk_id WHERE c.project_id = ?) AS chunk_vectors,
  (SELECT count(DISTINCT entry_id) FROM knowledge_chunk WHERE project_id = ?) AS entries_with_chunks,
  (SELECT count(DISTINCT v.model) FROM knowledge_chunk_vector v JOIN knowledge_chunk c ON c.id = v.chunk_id WHERE c.project_id = ?) AS distinct_models,
  (SELECT count(*) FROM knowledge_chunk_vector v JOIN knowledge_chunk c ON c.id = v.chunk_id WHERE c.project_id = ? AND v.dimensions <> 384) AS dimension_mismatches,
  (SELECT count(*) FROM knowledge_chunk_vector v JOIN knowledge_chunk c ON c.id = v.chunk_id WHERE c.project_id = ? AND v.needs_reindex IS TRUE) AS needs_reindex,
  (SELECT count(*) FROM knowledge_chunk WHERE project_id = ? AND quarantine_state = 'quarantined') AS quarantined,
  (SELECT count(*) FROM knowledge_chunk WHERE project_id = ? AND quarantine_state = 'blocked') AS blocked,
  (SELECT count(*) FROM knowledge_chunk WHERE project_id = ? AND (actor IS NULL OR actor = '' OR actor_source IS NULL OR actor_source = '' OR trust_tier IS NULL OR trust_tier = '')) AS missing_metadata_fields,
  (SELECT count(*) FROM knowledge_chunk_vector v WHERE NOT EXISTS (SELECT 1 FROM knowledge_chunk c WHERE c.id = v.chunk_id)) AS orphan_vectors`;

/** The corpus-wide integrity counters (FSD §3.6.7). */
const HEALTH_SQL = `
SELECT
  (SELECT count(*) FROM knowledge_chunk c WHERE NOT EXISTS (SELECT 1 FROM knowledge_chunk_vector v WHERE v.chunk_id = c.id)) AS chunks_without_vector,
  (SELECT count(*) FROM knowledge_chunk_vector v WHERE NOT EXISTS (SELECT 1 FROM knowledge_chunk c WHERE c.id = v.chunk_id)) AS vectors_without_chunk,
  (SELECT count(*) FROM knowledge_chunk_vector WHERE dimensions <> 384) AS dimension_mismatches,
  (SELECT count(DISTINCT model) FROM knowledge_chunk_vector) AS distinct_models,
  (SELECT count(*) FROM knowledge_chunk_vector WHERE project_id IS NULL OR project_id = '') AS vector_rows_missing_project`;

/** Reconcile the live chunk schema with the ledger — READ ONLY. */
async function reconcileChunkSchema(db: DatabaseAdapter) {
  const reconciler = new ChunkSchemaReconciler(
    createAdapterSchemaReader(db), toChunkMigrationEngine(db.getEngine()),
  );
  return reconciler.reconcile();
}

/** The FSD-shaped schema verdict of the live schema. */
export async function buildChunkSchemaVerdict(db: DatabaseAdapter): Promise<ChunkSchemaVerdict> {
  const result = await reconcileChunkSchema(db);
  return {
    ledger_version: result.ledgerVersion,
    live_version: result.liveVersion,
    reconciled: result.reconciled,
    verdict: result.verdict,
    reason_code: result.reasonCode,
  };
}

/** The counters of one project (FSD §3.6.6). */
export async function buildChunkStats(db: DatabaseAdapter, projectId: string): Promise<ChunkStats> {
  const row = await db.getAsync<Record<string, unknown>>(STATS_SQL, Array(9).fill(projectId));
  return {
    project_id: projectId,
    chunks: count(row?.chunks),
    chunk_vectors: count(row?.chunk_vectors),
    entries_with_chunks: count(row?.entries_with_chunks),
    distinct_models: count(row?.distinct_models),
    dimension_mismatches: count(row?.dimension_mismatches),
    needs_reindex: count(row?.needs_reindex),
    quarantined: count(row?.quarantined),
    blocked: count(row?.blocked),
    missing_metadata_fields: count(row?.missing_metadata_fields),
    orphan_vectors: count(row?.orphan_vectors),
  };
}

/** The health verdict of the chunk store (FSD §3.6.7). */
export async function buildChunkHealth(db: DatabaseAdapter): Promise<ChunkHealth> {
  const reconciliation = await reconcileChunkSchema(db);
  const schema = mapSchemaVerdict(reconciliation);
  const counters = await readHealthCounters(db);
  const checks = buildChecks(reconciliation.missingTables, schema, counters);
  const healthy = schema.verdict === 'PASS' && Object.values(checks).every((check) => check);
  return {
    status: healthy ? 'healthy' : 'unhealthy',
    schema, checks, counters,
    embedding: buildEmbeddingHealth(db),
    httpStatus: healthy ? 200 : 503,
  };
}

/** The FSD-shaped verdict of a reconciliation. */
function mapSchemaVerdict(reconciliation: Awaited<ReturnType<typeof reconcileChunkSchema>>): ChunkSchemaVerdict {
  return {
    ledger_version: reconciliation.ledgerVersion,
    live_version: reconciliation.liveVersion,
    reconciled: reconciliation.reconciled,
    verdict: reconciliation.verdict,
    reason_code: reconciliation.reasonCode,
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
/** The integrity counters — a missing chunk table yields zeroes, not an error. */
async function readHealthCounters(db: DatabaseAdapter): Promise<Record<string, number>> {
  const row = await readOptionalRow(db, HEALTH_SQL);
  return {
    chunks_without_vector: count(row?.chunks_without_vector),
    vectors_without_chunk: count(row?.vectors_without_chunk),
    dimension_mismatches: count(row?.dimension_mismatches),
    distinct_models: count(row?.distinct_models),
    // BR-W2-16 (TDD §5.8.1 point 5): drift detector — SQLite does NOT enforce
    // the NOT NULL of the 020 column, so a missing/empty stamp stays visible.
    vector_rows_missing_project: count(row?.vector_rows_missing_project),
  };
}

/** The seven checks of the chunk health (FSD §3.6.7 + TDD §3.4). */
function buildChecks(
  missingTables: readonly string[], schema: ChunkSchemaVerdict, counters: Record<string, number>,
): Record<string, boolean> {
  return {
    chunk_table_present: !missingTables.includes('knowledge_chunk'),
    chunk_vector_table_present: !missingTables.includes('knowledge_chunk_vector'),
    quarantine_table_present: !missingTables.includes('knowledge_quarantine'),
    ledger_row_present: schema.ledger_version !== null,
    boot_path_is_read_only: scanBootPath().readOnly,
    cardinality_ok: counters.chunks_without_vector === 0 && counters.vectors_without_chunk === 0,
    model_space_uniform: counters.dimension_mismatches === 0 && counters.distinct_models <= 1,
  };
}

/** The embedding backend health (AC1.5) — SEPARATE from the LLM health. */
function buildEmbeddingHealth(db: DatabaseAdapter): EmbeddingAvailability {
  const guard = new ChunkModelSpaceGuard(db);
  return { ...getEmbeddingAvailability(), backend: guard.backendKind() };
}

/** The integer value of a count column. */
function count(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
