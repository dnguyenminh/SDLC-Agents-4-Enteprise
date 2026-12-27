/**
 * PostgreSQL Schema Ensure — runs on startup to guarantee index tables
 * (files, symbols, body_embeddings) exist with correct schema.
 *
 * Fixes SA4E schema mismatch: PG migration created incompatible schema
 * vs what engine/db/schema.ts (SQLite) defines. This ensures both engines
 * have identical table structure for the indexing pipeline.
 *
 * Safe to run multiple times (uses IF NOT EXISTS + IF NOT EXISTS for columns).
 */

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { ensureModulesSchema } from './pg-modules-schema.js';
import { ensureKbVectorSchema } from './kb-vector-schema-ensure.js';
import { ensurePgIndexTables, safeExec } from './pg-index-tables.js';
import { ensureRefIsolationSchema } from '../../modules/memory/refs/ref-isolation-schema-ensure.js';
import pino from 'pino';

const logger = pino({ name: 'pg-schema-ensure' });

/**
 * Ensure PostgreSQL has the correct index schema on startup.
 * Called from PostgresAdapter.connect() or server init when engine=postgresql.
 */
export async function ensurePostgresIndexSchema(adapter: DatabaseAdapter): Promise<void> {
  if (adapter.getEngine() !== 'postgresql') return;
  if (!adapter.isConnected()) return;

  try {
    await ensurePgIndexTables(adapter); // 1-3. The files / symbols / body_embeddings tables.
    await ensureQueueAndIndexes(adapter);
    await ensureIndexingColumns(adapter);
    await ensureSupportingTables(adapter);
    await ensureExtraIndexesAndAutovacuum(adapter);
    // 11. SA4E-467: the KB vector store v2 — the pgvector `embedding` column,
    // the provenance columns, the UNIQUE index on entry_id and the HNSW ANN
    // index. The version gate inside the migration aborts (loudly, zero
    // writes) when pgvector is missing or too old.
    await ensureKbVectorSchema(adapter, logger);
    // 12. SA4E-481: ref_name, archived_at, COALESCE unique index, repo_key, audit table.
    await ensureRefIsolationSchema(adapter);

    logger.info('[pg-schema-ensure] Index schema verified/fixed');
  } catch (err) {
    logger.error({ err }, '[pg-schema-ensure] Schema ensure failed (non-fatal)');
  }
}
/** Steps 4–5 — pending_tasks serial id, the dropped entry_id FK and the base indexes. */
async function ensureQueueAndIndexes(adapter: DatabaseAdapter): Promise<void> {
  // 4. Ensure pending_tasks has serial ID
  await safeExec(adapter, `CREATE SEQUENCE IF NOT EXISTS pending_tasks_id_seq`);
  await safeExec(adapter, `ALTER TABLE pending_tasks ALTER COLUMN id SET DEFAULT nextval('pending_tasks_id_seq')`);

  // SA4E-171: Drop FK on pending_tasks.entry_id → knowledge_entries(id)
  // This allows entry_id to store symbolId for CODE_ENRICHMENT tasks (OI-01)
  await safeExec(adapter, `ALTER TABLE pending_tasks DROP CONSTRAINT IF EXISTS pending_tasks_entry_id_fkey`);
  // 5. Ensure indexes exist
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_files_project ON files(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_files_relpath ON files(relative_path)',
    'CREATE INDEX IF NOT EXISTS idx_symbols_project ON symbols(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_id)',
    'CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(name)',
    'CREATE INDEX IF NOT EXISTS idx_symbols_kind ON symbols(kind)',
    'CREATE INDEX IF NOT EXISTS idx_body_symbol ON body_embeddings(symbol_id)',
  ];
  for (const idx of indexes) {
    await safeExec(adapter, idx);
  }
}
/** Files table: the full column set of the indexing-engine INSERT. */
const FILE_COLUMNS = [
  'content_hash TEXT NOT NULL DEFAULT \'\'',
  'size_bytes INTEGER NOT NULL DEFAULT 0',
  'line_count INTEGER NOT NULL DEFAULT 0',
  'last_indexed TEXT DEFAULT NULL',
  'file_created_at TEXT DEFAULT NULL',
  'file_author TEXT DEFAULT NULL',
  'file_version TEXT DEFAULT NULL',
  'file_modified_at TEXT DEFAULT NULL',
];
/** Symbols table: the enhanced columns of applyGraphMigrationsSync (+ SA4E-107 LLM enrichment). */
const SYMBOL_COLUMNS = [
  'is_exported INTEGER DEFAULT 0',
  'complexity INTEGER DEFAULT 0',
  'parent_symbol_id INTEGER DEFAULT NULL',
  'parameters TEXT DEFAULT NULL',
  'return_type TEXT DEFAULT NULL',
  'decorators TEXT DEFAULT NULL',
  'is_async INTEGER DEFAULT 0',
  'doc_comment_full TEXT DEFAULT NULL',
  'modifiers TEXT DEFAULT NULL',
  'file_path TEXT DEFAULT NULL',
  // SA4E-107: LLM enrichment columns
  'enrichment_status TEXT DEFAULT NULL',
  'summary TEXT DEFAULT NULL',
  'pseudo_code TEXT DEFAULT NULL',
  'llm_tags TEXT DEFAULT NULL',
  'enriched_at TEXT DEFAULT NULL',
];
/** Steps 6–7 — the knowledge_entries vector column and every column the indexing engine writes. */
async function ensureIndexingColumns(adapter: DatabaseAdapter): Promise<void> {
  // 6. Ensure knowledge_entries has vector column
  await safeExec(adapter, `ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS vector BYTEA DEFAULT NULL`);

  // 7. Add ALL columns used by indexing engine (from engine/db/migrations.ts + indexing-engine.ts)
  // Files table: full column set from indexing-engine.ts INSERT
  for (const col of FILE_COLUMNS) {
    await safeExec(adapter, `ALTER TABLE files ADD COLUMN IF NOT EXISTS ${col}`);
  }

  // Symbols table: enhanced columns from migrations.ts applyGraphMigrationsSync
  for (const col of SYMBOL_COLUMNS) {
    await safeExec(adapter, `ALTER TABLE symbols ADD COLUMN IF NOT EXISTS ${col}`);
  }
}
/** Step 8 — the supporting tables of migrations.ts, in dependency order (SA4E-104: relationships.project_id for older tables). */
const SUPPORTING_TABLES_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS relationships (
    id SERIAL PRIMARY KEY, project_id TEXT NOT NULL DEFAULT '', source_symbol_id INTEGER NOT NULL, target_symbol TEXT NOT NULL,
    target_symbol_id INTEGER, kind TEXT NOT NULL, file_path TEXT NOT NULL DEFAULT '', line INTEGER NOT NULL DEFAULT 0, metadata TEXT
  )`,
  `ALTER TABLE relationships ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT ''`,
  `CREATE TABLE IF NOT EXISTS file_index (
    path TEXT PRIMARY KEY, mtime INTEGER NOT NULL DEFAULT 0, content_hash TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL DEFAULT 0, last_indexed TEXT NOT NULL DEFAULT (NOW()::TEXT), symbol_count INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS graph_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS code_dependencies (
    id SERIAL PRIMARY KEY, source_file_id INTEGER NOT NULL, target_file_id INTEGER, target_path TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS code_call_graph (
    id SERIAL PRIMARY KEY, caller_symbol_id INTEGER NOT NULL, callee_symbol_id INTEGER NOT NULL, call_site_line INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS code_imports (
    id SERIAL PRIMARY KEY, file_id INTEGER NOT NULL, imported_name TEXT NOT NULL DEFAULT '', source_module TEXT NOT NULL DEFAULT '', is_default INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS modules (
    id SERIAL PRIMARY KEY, project_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', path TEXT
  )`,
];
async function ensureSupportingTables(adapter: DatabaseAdapter): Promise<void> {
  for (const ddl of SUPPORTING_TABLES_DDL) await safeExec(adapter, ddl);
  await ensureModulesSchema(adapter); // column parity — see pg-modules-schema.ts (42703 root_path)
}
/** Steps 9–10 — the additional indexes and the aggressive autovacuum of the high-churn tables. */
async function ensureExtraIndexesAndAutovacuum(adapter: DatabaseAdapter): Promise<void> {
  // 9. Additional indexes
  await safeExec(adapter, 'CREATE INDEX IF NOT EXISTS idx_sym_parent ON symbols(parent_symbol_id)');
  await safeExec(adapter, 'CREATE INDEX IF NOT EXISTS idx_sym_exported ON symbols(is_exported)');
  await safeExec(adapter, 'CREATE INDEX IF NOT EXISTS idx_sym_file_kind ON symbols(file_id, kind)');
  await safeExec(adapter, 'CREATE INDEX IF NOT EXISTS idx_rel_source_kind ON relationships(source_symbol_id, kind)');
  await safeExec(adapter, 'CREATE INDEX IF NOT EXISTS idx_file_index_hash ON file_index(content_hash)');

  // 10. High-churn tables: keep autovacuum aggressive so it finishes before
  // conflicting locks cancel it (pg_log: "canceling autovacuum task" while
  // scanning pending_tasks / vacuuming knowledge_entries tsvector index).
  // These are queue/knowledge tables with heavy UPDATE churn — the default
  // scale factor (0.2) and cost delay let them bloat for hours first.
  await safeExec(adapter, `ALTER TABLE pending_tasks SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_cost_delay = 0)`);
  await safeExec(adapter, `ALTER TABLE knowledge_entries SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_vacuum_cost_delay = 0)`);
}
