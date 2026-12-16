/**
 * The stats payload of the KB vector store — SA4E-467 (TDD §6.1).
 *
 * ENGINE PARITY: the `embedding` column is PostgreSQL-only (TDD §4.4 D-3) —
 * SQLite keeps the BLOB `vector` column as its ANN source. The SQL therefore
 * adapts to the measured schema instead of assuming pgvector.
 */

import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { HNSW_INDEX_NAME } from '../../modules/memory/vector/vector-store.js';
import { readDriftArtefact } from './kb-vector-drift-artefact.js';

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
  const legacy = hasLegacyVector
    ? await db.getAsync<{ with_vector: number }>(
      'SELECT COUNT(*) AS with_vector FROM knowledge_entries WHERE vector IS NOT NULL')
    : undefined;
  const skippedByReason = await groupCount(db, 'provenance_source', 'legacy_bytea_hash_space');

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
    legacyPool: {
      knowledgeEntriesWithVector: Number(legacy?.with_vector ?? 0),
      migrated: Number(byProvenanceSource.legacy_bytea_converted ?? 0),
      skipped: Number(skippedByReason.legacy_bytea_hash_space ?? 0),
      skippedByReason,
      reembedded: Number(byProvenanceSource.onnx_reembed ?? 0),
    },
    // The searchable corpus lives in exactly ONE vector space (TDD §6.1 / V-9):
    // the quarantined rows hold no embedding and are therefore excluded.
    distinctModels: Number(vectors?.distinct_models ?? 0),
    hashRowsInOnnxColumn: Number(vectors?.hash_in_onnx ?? 0),
    legacyTextDrift: readDriftArtefact(),
    measuredAt: new Date().toISOString(),
  };
}

/** The group-by counts of one column. */
export async function groupCount(
  db: DatabaseAdapter,
  column: string,
  filter?: string,
): Promise<Record<string, number>> {
  const where = filter ? ` WHERE ${column} = ?` : '';
  const params = filter ? [filter] : [];
  const rows = await db.allAsync<{ key: string | null; cnt: number }>(
    `SELECT ${column} AS key, COUNT(*) AS cnt FROM knowledge_vectors${where} GROUP BY 1`,
    params,
  );
  const out: Record<string, number> = {};
  for (const row of rows) out[String(row.key ?? 'null')] = Number(row.cnt);
  return out;
}

/** true when the column exists — the schema is engine-specific (TDD §4.4). */
export async function hasColumn(
  db: DatabaseAdapter,
  table: string,
  column: string,
): Promise<boolean> {
  if (db.getEngine() === 'postgresql') {
    const row = await db.getAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?`,
      [table, column]);
    return Number(row?.cnt ?? 0) > 0;
  }
  const rows = await db.allAsync<{ name: string }>(
    `SELECT name FROM pragma_table_info('${table}')`);
  return rows.some((r) => r.name === column);
}
