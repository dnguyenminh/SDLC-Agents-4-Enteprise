/**
 * Graph schema migration steps (V3) — split out of migration-steps.ts so every
 * module stays within the repo size gate (≤ 200 lines/file, ≤ 20 logical SLOC
 * per function).
 *
 * SA4E-454: the `relationships.kind` CHECK constraint is derived from the
 * canonical relationship-kind contract (../graph/relationship-kinds.js), so the
 * DDL can never drift away from the kinds the parsers emit.
 */

import pino from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getExistingColumns } from './db-columns.js';
import { relationshipKindCheckClause } from '../graph/relationship-kinds.js';

const logger = pino({ name: 'migrations' });

/** Enhanced symbol columns added for tree-sitter (KSA-145/153). */
const ENHANCED_SYMBOL_COLUMNS = [
  { name: 'parameters', type: 'TEXT' },
  { name: 'return_type', type: 'TEXT' },
  { name: 'parent_symbol_id', type: 'INTEGER' },
  { name: 'decorators', type: 'TEXT' },
  { name: 'complexity', type: 'INTEGER' },
  { name: 'is_async', type: 'INTEGER DEFAULT 0' },
  { name: 'is_exported', type: 'INTEGER DEFAULT 0' },
  { name: 'doc_comment_full', type: 'TEXT' },
  { name: 'modifiers', type: 'TEXT' },
] as const;

/** V3 relationships table + indexes (kind CHECK = canonical contract). */
const RELATIONSHIPS_DDL = `
CREATE TABLE IF NOT EXISTS relationships (
    id INTEGER PRIMARY KEY,
    source_symbol_id INTEGER NOT NULL,
    target_symbol TEXT NOT NULL,
    target_symbol_id INTEGER,
    kind TEXT NOT NULL ${relationshipKindCheckClause()},
    file_path TEXT NOT NULL,
    line INTEGER NOT NULL,
    metadata TEXT,
    FOREIGN KEY (source_symbol_id) REFERENCES symbols(id) ON DELETE CASCADE,
    FOREIGN KEY (target_symbol_id) REFERENCES symbols(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_rel_source_kind ON relationships(source_symbol_id, kind);
CREATE INDEX IF NOT EXISTS idx_rel_target_kind ON relationships(target_symbol, kind);
CREATE INDEX IF NOT EXISTS idx_rel_file ON relationships(file_path);
  `;

/** V3 file_index table + index. */
const FILE_INDEX_DDL = `
CREATE TABLE IF NOT EXISTS file_index (
    path TEXT PRIMARY KEY,
    mtime INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    last_indexed TEXT NOT NULL DEFAULT (datetime('now')),
    symbol_count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_file_index_hash ON file_index(content_hash);
  `;

/** V3 graph_meta table + seed rows. */
const GRAPH_META_DDL = `
CREATE TABLE IF NOT EXISTS graph_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
INSERT OR IGNORE INTO graph_meta (key, value) VALUES ('schema_version', '3');
INSERT OR IGNORE INTO graph_meta (key, value) VALUES ('last_checkpoint', '');
INSERT OR IGNORE INTO graph_meta (key, value) VALUES ('total_nodes', '0');
INSERT OR IGNORE INTO graph_meta (key, value) VALUES ('total_edges', '0');
  `;

/** V3 body_embeddings table + index. */
const BODY_EMBEDDINGS_DDL = `
CREATE TABLE IF NOT EXISTS body_embeddings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol_id INTEGER NOT NULL,
    chunk_index INTEGER NOT NULL DEFAULT 0,
    embedding BYTEA NOT NULL,
    token_count INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(symbol_id, chunk_index),
    FOREIGN KEY (symbol_id) REFERENCES symbols(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_body_embeddings_symbol ON body_embeddings(symbol_id);
  `;

/** Add the enhanced symbol columns (idempotent). Returns the number added. */
async function addEnhancedColumns(db: QueryDatabaseAdapter): Promise<number> {
  const existing = await getExistingColumns(db, 'symbols');
  let added = 0;
  for (const col of ENHANCED_SYMBOL_COLUMNS) {
    if (existing.has(col.name)) continue;
    try {
      await db.execAsync(`ALTER TABLE symbols ADD COLUMN ${col.name} ${col.type}`);
      added++;
    } catch { /* Column may already exist */ }
  }
  return added;
}

/** Create the indexes that back the enhanced symbol columns (best effort). */
async function createEnhancedIndexes(db: QueryDatabaseAdapter): Promise<void> {
  try {
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_parent ON symbols(parent_symbol_id)');
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_exported ON symbols(is_exported)');
    await db.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_file_kind ON symbols(file_id, kind)');
  } catch { /* Indexes may already exist */ }
}

/** Migration V3 — graph schema (KSA-145/153/169), SQLite synchronous DDL. */
export async function applyGraphMigrationsSync(db: QueryDatabaseAdapter): Promise<void> {
  logger.error('[migrations] Running graph schema migrations (SQLite sync)...');
  const added = await addEnhancedColumns(db);
  if (added > 0) {
    logger.error(`[migrations] Added ${added} enhanced symbol columns`);
    await createEnhancedIndexes(db);
  }
  await db.execAsync(RELATIONSHIPS_DDL);
  logger.error('[migrations] Relationships table ready');
  await db.execAsync(FILE_INDEX_DDL);
  logger.error('[migrations] File index table ready');
  await db.execAsync(GRAPH_META_DDL);
  logger.error('[migrations] Graph metadata table ready');
  await db.execAsync(BODY_EMBEDDINGS_DDL);
  logger.error('[migrations] Body embeddings table ready');
  await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [3]);
  logger.error('[migrations] Schema version set to 3 (sync)');
}
