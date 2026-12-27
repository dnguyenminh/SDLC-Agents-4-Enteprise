/**
 * 008-kb-vector-ann-ddl — the DDL statements of the pgvector migration.
 *
 * SA4E-467 (TDD §4.3). The statements live in their own module so the
 * migration file keeps its size budget and so the ORDER is explicit:
 *
 *   1. the columns + the UNIQUE index + the operational indexes,
 *   2. the backfill (the migration script),
 *   3. the re-embed (the drain),
 *   4. the HNSW index (build or REINDEX),
 *   5. `ANALYZE knowledge_vectors`.
 *
 * The ANN index is therefore NOT part of `MIGRATE_008_STATEMENTS` — it is
 * deferred to `MIGRATE_008_ANN_INDEX_STATEMENTS` (M12, TDD §4.3 N6).
 */

/** The HNSW index of the ANN (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';

/** The DDL statements of the migration, in execution order (TDD §4.3). */
export const MIGRATE_008_STATEMENTS: readonly string[] = [
  `ALTER TABLE knowledge_vectors
     ADD COLUMN IF NOT EXISTS embedding vector(384)`,
  `ALTER TABLE knowledge_vectors
     ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
     ADD COLUMN IF NOT EXISTS source                TEXT,
     ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
     ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
     ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
     ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
     ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
     WHERE needs_reindex`,
  `CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model)`,
];

/**
 * The DEFERRED ANN index statements (TDD §4.3, step 4).
 *
 * They run AFTER the backfill and the re-embed — never before.
 */
export const MIGRATE_008_ANN_INDEX_STATEMENTS: readonly string[] = [
  `CREATE INDEX IF NOT EXISTS ${HNSW_INDEX_NAME}
     ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
     WITH (m = 16, ef_construction = 64)`,
  `ANALYZE knowledge_vectors`,
];

/** The ivfflat fallback statements (TDD §4.3) — deferred with the HNSW index. */
export const MIGRATE_008_IVFFLAT_STATEMENTS: readonly string[] = [
  `CREATE INDEX IF NOT EXISTS idx_kv_embedding_ivfflat
     ON knowledge_vectors USING ivfflat (embedding vector_cosine_ops)
     WITH (lists = 100)`,
  `ANALYZE knowledge_vectors`,
];
