/**
 * SA4E-461 Wave 2 — shared fixtures of the migration-020 test suites.
 */
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';

/** The base memory schema the 010 migration ALTERs (attribution columns). */
export const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS knowledge_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, summary TEXT NOT NULL,
  type TEXT NOT NULL, tier TEXT NOT NULL DEFAULT 'WORKING', scope TEXT NOT NULL DEFAULT 'USER',
  user_id TEXT DEFAULT NULL, project_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS memory_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, operation TEXT NOT NULL, entry_id INTEGER,
  session_id TEXT, agent_name TEXT, details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS search_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, query TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/** The controlled-apply options of the tests. */
export const OPTS = { appliedBy: 'dev-agent', backupRef: 'backup-020' };

/** Seed one chunk (+ its vector row) owned by a project. */
export async function seedChunkWithVector(
  db: SqliteAdapter, dbProjectId: string, entryId: number,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO knowledge_entries (id, content, summary, type, scope, project_id)
     VALUES (?, 'c', 's', 'CONTEXT', 'PROJECT', ?)`,
    [entryId, dbProjectId],
  );
  await db.runAsync(
    `INSERT INTO knowledge_chunk
       (id, entry_id, source_file_path, heading_path, chunk_index, token_count,
        content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
     VALUES (1, ?, 'doc.md', '', 0, 10, ?, 'CONTEXT', 'WORKING', 'PROJECT', ?, 'tester', 'explicit', 'trusted', 'body')`,
    [entryId, 'b'.repeat(64), dbProjectId],
  );
  await db.runAsync(
    `INSERT INTO knowledge_chunk_vector
       (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
        needs_reindex, provenance_source, provenance_confidence, actor, actor_source)
     VALUES (1, x'00', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', 384, ?, 'onnx', 0,
             'chunk_ingest', 'verified_recompute', 'tester', 'explicit')`,
    ['c'.repeat(64)],
  );
}
