/**
 * Graph schema DDL builders for the graph migrator.
 * Split out of migrator.ts so every module stays within the 200-line standard
 * (SA4E-223 / BR-18). SA4E-53: async + cross-engine (PostgreSQL + SQLite).
 */

import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { relationshipKindCheckClause } from './relationship-kinds.js';

export {
  addEnhancedSymbolColumns,
  addEnrichmentColumns,
  getExistingColumns,
} from './graph-schema-columns.js';

/** Build cross-engine DDL for the relationships table. */
export function buildGraphSchema(engine: string): string {
  const serial = engine === 'sqlite' ? 'INTEGER PRIMARY KEY' : 'SERIAL PRIMARY KEY';
  // SA4E-454: the kind CHECK is derived from the canonical relationship-kind
  // contract (./relationship-kinds.ts) — schema and parsers cannot drift apart.
  return `
CREATE TABLE IF NOT EXISTS relationships (
    id ${serial},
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
}

export function buildFileIndexSchema(engine: string): string {
  const ts = engine === 'sqlite' ? `(datetime('now'))` : 'current_timestamp';
  return `
CREATE TABLE IF NOT EXISTS file_index (
    path TEXT PRIMARY KEY,
    mtime INTEGER NOT NULL,
    content_hash TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    last_indexed TEXT NOT NULL DEFAULT ${ts},
    symbol_count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_file_index_hash ON file_index(content_hash);
`;
}

export function buildGraphMetaSchema(engine: string): string {
  const conflict = engine === 'sqlite' ? 'INSERT OR IGNORE' : 'INSERT';
  const onConflict = engine === 'sqlite' ? '' : ' ON CONFLICT (key) DO NOTHING';
  return `
CREATE TABLE IF NOT EXISTS graph_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
${conflict} INTO graph_meta (key, value) VALUES ('schema_version', '3')${onConflict};
${conflict} INTO graph_meta (key, value) VALUES ('last_checkpoint', '')${onConflict};
${conflict} INTO graph_meta (key, value) VALUES ('total_nodes', '0')${onConflict};
${conflict} INTO graph_meta (key, value) VALUES ('total_edges', '0')${onConflict};
`;
}

export function buildBodyEmbeddingsSchema(engine: string): string {
  const serial = engine === 'sqlite' ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'SERIAL PRIMARY KEY';
  const ts = engine === 'sqlite' ? `(datetime('now'))` : 'current_timestamp';
  return `
CREATE TABLE IF NOT EXISTS body_embeddings (
    id ${serial},
    project_id TEXT NOT NULL DEFAULT '',
    symbol_id INTEGER NOT NULL,
    chunk_index INTEGER NOT NULL DEFAULT 0,
    embedding BYTEA NOT NULL,
    token_count INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${ts},
    UNIQUE(project_id, symbol_id, chunk_index),
    FOREIGN KEY (symbol_id) REFERENCES symbols(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_body_embeddings_symbol ON body_embeddings(symbol_id);
`;
}

/** Execute DDL, ignoring "already exists" errors (idempotent). */
export async function execIdempotent(adapter: DatabaseAdapter, sql: string): Promise<void> {
  // Split on semicolons and execute each statement individually
  const stmts = sql.split(';').map(s => s.trim()).filter(s => s.length > 0);
  for (const stmt of stmts) {
    try {
      await adapter.execAsync(stmt);
    } catch (err: unknown) {
      const msg = (err as Error).message ?? '';
      if (msg.includes('already exists') || msg.includes('duplicate column')) continue;
      throw err;
    }
  }
}
