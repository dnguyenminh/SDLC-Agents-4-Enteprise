/**
 * Migration 010 DDL — grounded chunk schema and durable schema ledger.
 *
 * SA4E-460 / C2 (TDD §4.2–§4.5). PostgreSQL uses pgvector; SQLite stores the
 * same logical attributes in a BLOB for exact-scan parity. Every statement is
 * additive and forward-only — there is NO rollback (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`).
 *
 * `CREATE EXTENSION` is deliberately absent: the pgvector extension belongs to
 * the environment pre-flight, never to migration 010 (TDD §4.3).
 *
 * The canonical order is: attribution columns (B-22) -> backfill -> chunk
 * schema + indexes. The attribution columns MUST come first because the
 * PostgreSQL indexes on `memory_audit(project_id, created_at)` and
 * `search_log(project_id, created_at)` reference those columns.
 */

export type ChunkMigrationEngine = 'sqlite' | 'postgresql';

/** The four tables owned by migration 010 (TDD §4.2). */
export const CHUNK_SCHEMA_TABLES = [
  'knowledge_chunk',
  'knowledge_chunk_vector',
  'knowledge_quarantine',
  'kb_schema_ledger',
] as const;

/** The controlled version of migration 010. */
export const CHUNK_MIGRATION_VERSION = 10;

/** The controlled name of migration 010 (the ledger `name` column). */
export const CHUNK_MIGRATION_NAME = 'add_knowledge_chunk';

export const POSTGRES_CHUNK_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS knowledge_chunk (
    id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL, source_file_path TEXT NOT NULL, page INTEGER, heading_path TEXT NOT NULL DEFAULT '', chunk_index INTEGER NOT NULL, token_count INTEGER NOT NULL, content_hash TEXT NOT NULL, ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), type TEXT NOT NULL, tier TEXT NOT NULL, scope TEXT NOT NULL, project_id TEXT NOT NULL, ref_name TEXT, actor TEXT NOT NULL, actor_source TEXT NOT NULL, trust_tier TEXT NOT NULL, quarantine_state TEXT NOT NULL DEFAULT 'none', masked BOOLEAN NOT NULL DEFAULT TRUE, body TEXT NOT NULL,
    CONSTRAINT fk_knowledge_chunk_entry FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, CONSTRAINT uq_knowledge_chunk_entry_index UNIQUE (entry_id, chunk_index), CONSTRAINT ck_knowledge_chunk_index CHECK (chunk_index >= 0), CONSTRAINT ck_knowledge_chunk_tokens CHECK (token_count > 0 AND token_count <= 512), CONSTRAINT ck_knowledge_chunk_hash CHECK (char_length(content_hash) = 64),
    CONSTRAINT ck_knowledge_chunk_scope CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED')), CONSTRAINT ck_knowledge_chunk_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CONSTRAINT ck_knowledge_chunk_trust CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CONSTRAINT ck_knowledge_chunk_quarantine CHECK (quarantine_state IN ('none', 'quarantined', 'blocked')), CONSTRAINT ck_knowledge_chunk_masked CHECK (masked)
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_chunk_vector (
    chunk_id INTEGER PRIMARY KEY, embedding vector(384) NOT NULL, model TEXT NOT NULL, dimensions INTEGER NOT NULL, content_hash TEXT NOT NULL, backend_kind TEXT NOT NULL, needs_reindex BOOLEAN NOT NULL DEFAULT FALSE, provenance_source TEXT NOT NULL, provenance_confidence TEXT NOT NULL, embedded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), actor TEXT NOT NULL, actor_source TEXT NOT NULL,
    CONSTRAINT fk_knowledge_chunk_vector_chunk FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CONSTRAINT ck_knowledge_chunk_vector_dimensions CHECK (dimensions = 384), CONSTRAINT ck_knowledge_chunk_vector_backend CHECK (backend_kind = 'onnx'), CONSTRAINT ck_knowledge_chunk_vector_hash CHECK (char_length(content_hash) = 64), CONSTRAINT ck_knowledge_chunk_vector_source CHECK (provenance_source IN ('chunk_ingest', 'chunk_reembed', 'legacy_chunk_import')), CONSTRAINT ck_knowledge_chunk_vector_confidence CHECK (provenance_confidence = 'verified_recompute'), CONSTRAINT ck_knowledge_chunk_vector_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_quarantine (
    id SERIAL PRIMARY KEY, entry_id INTEGER NOT NULL, chunk_id INTEGER, project_id TEXT NOT NULL, state TEXT NOT NULL, reason_code TEXT NOT NULL, reason_detail TEXT NOT NULL, trust_tier TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_by TEXT, reviewed_at TIMESTAMPTZ, resolution TEXT,
    CONSTRAINT fk_knowledge_quarantine_entry FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, CONSTRAINT fk_knowledge_quarantine_chunk FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CONSTRAINT ck_knowledge_quarantine_state CHECK (state IN ('quarantined', 'blocked')), CONSTRAINT ck_knowledge_quarantine_trust CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CONSTRAINT ck_knowledge_quarantine_resolution CHECK (resolution IS NULL OR resolution IN ('promoted', 'dismissed')), CONSTRAINT ck_knowledge_quarantine_actor_source CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CONSTRAINT ck_knowledge_quarantine_review CHECK ((resolution IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (resolution IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
  )`,
  `CREATE TABLE IF NOT EXISTS kb_schema_ledger (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL, statement_count INTEGER NOT NULL, checksum TEXT NOT NULL, CONSTRAINT ck_kb_schema_ledger_statements CHECK (statement_count >= 0)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_kc_entry_chunk ON knowledge_chunk(entry_id, chunk_index)',
  'CREATE INDEX IF NOT EXISTS idx_kc_project_state ON knowledge_chunk(project_id, quarantine_state)',
  'CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)',
  'CREATE INDEX IF NOT EXISTS idx_kc_trust ON knowledge_chunk(trust_tier)',
  'CREATE INDEX IF NOT EXISTS idx_kcv_model ON knowledge_chunk_vector(model)',
  'CREATE INDEX IF NOT EXISTS idx_kcv_needs_reindex ON knowledge_chunk_vector(needs_reindex) WHERE needs_reindex',
  'CREATE INDEX IF NOT EXISTS idx_kcv_hash ON knowledge_chunk_vector(content_hash)',
  'CREATE INDEX IF NOT EXISTS idx_kq_project_state ON knowledge_quarantine(project_id, state)',
  'CREATE INDEX IF NOT EXISTS idx_kq_entry_state ON knowledge_quarantine(entry_id, state)',
  'CREATE INDEX IF NOT EXISTS idx_memory_audit_project_created ON memory_audit(project_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_search_log_project_created ON search_log(project_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_kcv_embedding_hnsw ON knowledge_chunk_vector USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)',
];

export const SQLITE_CHUNK_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS knowledge_chunk (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL, source_file_path TEXT NOT NULL, page INTEGER, heading_path TEXT NOT NULL DEFAULT '', chunk_index INTEGER NOT NULL, token_count INTEGER NOT NULL, content_hash TEXT NOT NULL, ingested_at TEXT NOT NULL DEFAULT (datetime('now')), type TEXT NOT NULL, tier TEXT NOT NULL, scope TEXT NOT NULL, project_id TEXT NOT NULL, ref_name TEXT, actor TEXT NOT NULL, actor_source TEXT NOT NULL, trust_tier TEXT NOT NULL, quarantine_state TEXT NOT NULL DEFAULT 'none', masked INTEGER NOT NULL DEFAULT 1, body TEXT NOT NULL,
    FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, UNIQUE(entry_id, chunk_index), CHECK (chunk_index >= 0), CHECK (token_count > 0 AND token_count <= 512), CHECK (length(content_hash) = 64), CHECK (scope IN ('USER', 'WORKSPACE', 'PROJECT', 'SHARED')), CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CHECK (quarantine_state IN ('none', 'quarantined', 'blocked')), CHECK (masked = 1)
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_chunk_vector (
    chunk_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL, model TEXT NOT NULL, dimensions INTEGER NOT NULL, content_hash TEXT NOT NULL, backend_kind TEXT NOT NULL, needs_reindex INTEGER NOT NULL DEFAULT 0, provenance_source TEXT NOT NULL, provenance_confidence TEXT NOT NULL, embedded_at TEXT NOT NULL DEFAULT (datetime('now')), actor TEXT NOT NULL, actor_source TEXT NOT NULL,
    FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CHECK (dimensions = 384), CHECK (backend_kind = 'onnx'), CHECK (length(content_hash) = 64), CHECK (provenance_source IN ('chunk_ingest', 'chunk_reembed', 'legacy_chunk_import')), CHECK (provenance_confidence = 'verified_recompute'), CHECK (actor_source IN ('explicit', 'session', 'sentinel'))
  )`,
  `CREATE TABLE IF NOT EXISTS knowledge_quarantine (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL, chunk_id INTEGER, project_id TEXT NOT NULL, state TEXT NOT NULL, reason_code TEXT NOT NULL, reason_detail TEXT NOT NULL, trust_tier TEXT NOT NULL, actor TEXT NOT NULL, actor_source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), reviewed_by TEXT, reviewed_at TEXT, resolution TEXT,
    FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE, FOREIGN KEY (chunk_id) REFERENCES knowledge_chunk(id) ON DELETE CASCADE, CHECK (state IN ('quarantined', 'blocked')), CHECK (trust_tier IN ('trusted', 'unverified', 'suspicious')), CHECK (resolution IS NULL OR resolution IN ('promoted', 'dismissed')), CHECK (actor_source IN ('explicit', 'session', 'sentinel')), CHECK ((resolution IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (resolution IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
  )`,
  `CREATE TABLE IF NOT EXISTS kb_schema_ledger (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL DEFAULT (datetime('now')), applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL, statement_count INTEGER NOT NULL, checksum TEXT NOT NULL, CHECK (statement_count >= 0)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_kc_entry_chunk ON knowledge_chunk(entry_id, chunk_index)',
  'CREATE INDEX IF NOT EXISTS idx_kc_project_state ON knowledge_chunk(project_id, quarantine_state)',
  'CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)',
  'CREATE INDEX IF NOT EXISTS idx_kcv_model ON knowledge_chunk_vector(model)',
  'CREATE INDEX IF NOT EXISTS idx_kcv_needs_reindex ON knowledge_chunk_vector(needs_reindex) WHERE needs_reindex = 1',
  'CREATE INDEX IF NOT EXISTS idx_kq_project_state ON knowledge_quarantine(project_id, state)',
];

/** The additive B-22 columns (TDD §4.5). */
export const ATTRIBUTION_COLUMN_STATEMENTS: Record<ChunkMigrationEngine, readonly string[]> = {
  postgresql: [
    'ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT \'legacy\'',
    'ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS actor TEXT NOT NULL DEFAULT \'system\'',
    'ALTER TABLE memory_audit ADD COLUMN IF NOT EXISTS actor_source TEXT NOT NULL DEFAULT \'sentinel\'',
    'ALTER TABLE search_log ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT \'legacy\'',
    'ALTER TABLE search_log ADD COLUMN IF NOT EXISTS actor TEXT NOT NULL DEFAULT \'system\'',
    'ALTER TABLE search_log ADD COLUMN IF NOT EXISTS actor_source TEXT NOT NULL DEFAULT \'sentinel\'',
    'ALTER TABLE search_log ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT \'PROJECT\'',
    'ALTER TABLE search_log ADD COLUMN IF NOT EXISTS entry_id INTEGER',
  ],
  sqlite: [
    'ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT \'legacy\'',
    'ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT \'system\'',
    'ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT \'sentinel\'',
    'ALTER TABLE search_log ADD COLUMN project_id TEXT NOT NULL DEFAULT \'legacy\'',
    'ALTER TABLE search_log ADD COLUMN actor TEXT NOT NULL DEFAULT \'system\'',
    'ALTER TABLE search_log ADD COLUMN actor_source TEXT NOT NULL DEFAULT \'sentinel\'',
    'ALTER TABLE search_log ADD COLUMN scope TEXT NOT NULL DEFAULT \'PROJECT\'',
    'ALTER TABLE search_log ADD COLUMN entry_id INTEGER',
  ],
};

/** The historical-row backfill — rows are labelled, never deleted (TDD §4.5). */
export const ATTRIBUTION_BACKFILL_STATEMENTS: Record<ChunkMigrationEngine, readonly string[]> = {
  postgresql: [
    "UPDATE memory_audit SET project_id = COALESCE((SELECT ke.project_id FROM knowledge_entries ke WHERE ke.id = memory_audit.entry_id), 'legacy')",
  ],
  sqlite: [
    "UPDATE memory_audit SET project_id = COALESCE((SELECT ke.project_id FROM knowledge_entries ke WHERE ke.id = memory_audit.entry_id), 'legacy')",
  ],
};

/** The chunk schema statements of one engine. */
export function buildChunkSchemaStatements(engine: ChunkMigrationEngine): readonly string[] {
  return engine === 'postgresql'
    ? POSTGRES_CHUNK_SCHEMA_STATEMENTS
    : SQLITE_CHUNK_SCHEMA_STATEMENTS;
}

/**
 * The canonical ordered statement list of version 010.
 *
 * The checksum of the ledger row is the sha256 of THIS list — deterministic
 * for every engine and independent of what already existed in the catalogue.
 */
export function buildCanonicalVersion10Statements(engine: ChunkMigrationEngine): readonly string[] {
  return [
    ...ATTRIBUTION_COLUMN_STATEMENTS[engine],
    ...ATTRIBUTION_BACKFILL_STATEMENTS[engine],
    ...buildChunkSchemaStatements(engine),
  ];
}
