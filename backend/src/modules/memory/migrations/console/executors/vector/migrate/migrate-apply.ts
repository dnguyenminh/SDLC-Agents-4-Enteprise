/**
 * SA4E-467 / SA4E-479 — the WRITE side of the legacy bytea -> pgvector backfill (moved from
 * scripts/kb-vector-store/lib/migrate/migrate-apply.mjs). DDL idempotent (008), UPSERT batched
 * (one transaction per batch). M12: the HNSW index is built AFTER the backfill, then ANALYZE.
 */
import { HASH_BACKEND_MODEL } from '../../../../../vector/provenance.js';
import type { ClientConn } from './migrate-plan.js';
import { REQUEUE_STALE_SQL } from './migrate-sql.js';

export { RECIPE_A_SQL } from './migrate-sql.js';
/** The HNSW index of the ANN (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';

/** The 008 DDL (idempotent). `CREATE EXTENSION` is a DBA action, never a side effect. */
const DDL_STATEMENTS = [
  'ALTER TABLE knowledge_vectors ADD COLUMN IF NOT EXISTS embedding vector(384)',
  `ALTER TABLE knowledge_vectors
       ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS source                TEXT,
       ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
       ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
       ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
       ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
       ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id)',
  `CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
       WHERE needs_reindex`,
  'CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model)',
];

/** The UPSERT of one plan row. */
const UPSERT_SQL = `INSERT INTO knowledge_vectors
    (entry_id, vector, embedding, model, dimensions, content_hash, source,
     backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
    VALUES ($1, $2, $3::vector, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
    ON CONFLICT (entry_id) DO UPDATE SET
      vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
      dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
      source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
      needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
      provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;

/** The statement list of the DDL (also the plan's effects). */
export function migrateDdlStatements(): readonly string[] {
  return DDL_STATEMENTS;
}

/** Apply the 008 DDL. */
export async function applyDdl(conn: ClientConn): Promise<void> {
  for (const sql of DDL_STATEMENTS) await conn.client.query(sql);
}

/** M12: CREATE or REINDEX the HNSW index (schema-scoped existence check), then ANALYZE. */
export async function buildAnnIndex(conn: ClientConn) {
  const startedMs = Date.now();
  const existing = await conn.client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = $1 AND schemaname = current_schema()', [HNSW_INDEX_NAME]);
  const action = (existing.rowCount ?? 0) > 0 ? 'reindexed' : 'created';
  if (action === 'reindexed') await conn.client.query(`REINDEX INDEX ${HNSW_INDEX_NAME}`);
  else {
    await conn.client.query(`CREATE INDEX IF NOT EXISTS ${HNSW_INDEX_NAME}
         ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
         WITH (m = 16, ef_construction = 64)`);
  }
  await conn.client.query('ANALYZE knowledge_vectors');
  return { indexRebuiltAfterBackfill: true, indexName: HNSW_INDEX_NAME, action, rebuiltAt: new Date().toISOString(), buildMs: Date.now() - startedMs };
}

/** Write one batch in its own transaction; a failure rolls the batch back and propagates. */
async function writeBatch(conn: ClientConn, batch: readonly any[]): Promise<void> {
  await conn.client.query('BEGIN');
  try {
    for (const row of batch) {
      await conn.client.query(UPSERT_SQL, [
        row.entryId, row.bytes, row.embedding, row.model, row.dimensions, row.contentHash, row.source,
        row.backendKind, row.needsReindex, row.provenanceSource, row.provenanceConfidence,
      ]);
    }
    await conn.client.query('COMMIT');
  } catch (err) {
    await conn.client.query('ROLLBACK');
    throw err;
  }
}

/** The UPSERT, one batch per transaction. */
export async function applyRows(conn: ClientConn, plan: readonly any[], batchSize: number): Promise<void> {
  for (let i = 0; i < plan.length; i += batchSize) await writeBatch(conn, plan.slice(i, i + batchSize));
}

/** R-1: mark rows whose backend / model differs; hash rows relabelled, old ONNX rows quarantined. */
export async function markStale(conn: ClientConn, activeModel: string): Promise<number> {
  const relabelled = await conn.client.query(
    `UPDATE knowledge_vectors
        SET needs_reindex = TRUE, backend_kind = 'hash', model = $1
      WHERE backend_kind <> 'onnx' AND model IS DISTINCT FROM $1`, [HASH_BACKEND_MODEL]);
  const quarantined = await conn.client.query(
    `UPDATE knowledge_vectors
        SET needs_reindex = TRUE
      WHERE backend_kind = 'onnx' AND model IS DISTINCT FROM $1`, [activeModel]);
  return (relabelled.rowCount ?? 0) + (quarantined.rowCount ?? 0);
}

/** M9: does `pending_tasks` carry the `content_hash` column (schema-scoped)? */
export async function hasPendingTaskContentHash(conn: ClientConn): Promise<boolean> {
  const res = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'pending_tasks'
        AND column_name = 'content_hash'`);
  return (res.rowCount ?? 0) > 0;
}

/** R-2: re-enqueue one VECTOR_EMBEDDING task per stale row (payload text and hash from ONE expression). */
export async function requeueStale(conn: ClientConn, limit: number): Promise<number> {
  const res = await conn.client.query(REQUEUE_STALE_SQL(limit > 0), limit > 0 ? [limit] : []);
  return res.rowCount ?? 0;
}
