/**
 * SA4E-445 — Migration V9: content-addressable source body store.
 *
 * Why: `read_code_block` must read the file BODY from the database (not the
 * backend's filesystem) so it works in decoupled deployments where the code
 * lives on the EXTENSION machine and only metadata/embeddings reach the server.
 * V6 stores metadata (source_file_revision) + chunks (code_chunk, logical
 * `ast:` refs) + embedding text (code_chunk_fts) — but NEVER the raw body.
 *
 * V9 adds `file_content` keyed by `sfr_id` (one immutable row per
 * source_file_revision). It is populated at chunk time (Stage H) from the same
 * `source` the chunker already reads, so the body matches the pinned snapshot.
 *
 * Additive + idempotent; V6/V7/V8 are not touched.
 */
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';

const logger = pino({ name: 'migration-v9' });

const V9_SQL = `
CREATE TABLE IF NOT EXISTS file_content (
  sfr_id       TEXT PRIMARY KEY REFERENCES source_file_revision(id),
  content      TEXT NOT NULL,
  line_count   INTEGER,
  content_hash TEXT,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_file_content_hash ON file_content(content_hash);
`;

/** Apply V9. Requires source_file_revision (created by V6). */
export async function applyMigrationV9(db: QueryDatabaseAdapter): Promise<void> {
  await db.execAsync(V9_SQL);
  await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [9]);
  logger.info('[migrations] V9: file_content (DB-backed read_code_block body store)');
}