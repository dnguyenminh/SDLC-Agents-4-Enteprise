/**
 * The PostgreSQL index tables of the startup schema ensure.
 *
 * Extracted from `pg-schema-ensure.ts` (SA4E-467) so that file keeps its
 * 200-line budget. The DDL is idempotent: `CREATE TABLE IF NOT EXISTS` plus
 * the `safeExec` helper that ignores the "already exists" SQLSTATEs.
 */

import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import pino from 'pino';

const logger = pino({ name: 'pg-schema-ensure' });

/** PG SQLSTATE codes meaning "already exists / nothing to do" — safe to ignore. */
const IDEMPOTENT_SQLSTATES = new Set(['42P07', '42710', '42701', '42P01']);

/**
 * Execute DDL: redundant statements (already exists) are ignored by SQLSTATE
 * code; real errors (permission, syntax, …) are logged loudly, not swallowed.
 */
export async function safeExec(adapter: DatabaseAdapter, sql: string): Promise<void> {
  try {
    await adapter.runAsync(sql, []);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code && IDEMPOTENT_SQLSTATES.has(code)) return;
    logger.error({ err, sql: sql.trim().slice(0, 120) },
      '[pg-schema-ensure] DDL failed — schema may be incomplete');
  }
}

/** Steps 1–3 — the files / symbols / body_embeddings tables. */
export async function ensurePgIndexTables(adapter: DatabaseAdapter): Promise<void> {
  await ensureFilesTable(adapter);
  await ensureSymbolsTable(adapter);
  await ensureBodyEmbeddingsTable(adapter);
}
/** 1. The files table with the correct columns. */
async function ensureFilesTable(adapter: DatabaseAdapter): Promise<void> {
  await adapter.execAsync(`
      CREATE TABLE IF NOT EXISTS files (
        id SERIAL PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        relative_path TEXT NOT NULL DEFAULT '',
        language TEXT NOT NULL DEFAULT '',
        module TEXT,
        content_hash TEXT NOT NULL DEFAULT '',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        last_indexed TEXT NOT NULL DEFAULT (NOW()::TEXT),
        line_count INTEGER NOT NULL DEFAULT 0
      )
    `);
  await safeExec(adapter, `CREATE UNIQUE INDEX IF NOT EXISTS idx_files_project_path ON files(project_id, path)`);

}
/** 2. The symbols table. */
async function ensureSymbolsTable(adapter: DatabaseAdapter): Promise<void> {
  await adapter.execAsync(`
      CREATE TABLE IF NOT EXISTS symbols (
        id SERIAL PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        file_id INTEGER NOT NULL DEFAULT 0,
        name TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT '',
        signature TEXT,
        start_line INTEGER NOT NULL DEFAULT 0,
        end_line INTEGER NOT NULL DEFAULT 0,
        parent_symbol TEXT,
        visibility TEXT,
        doc_comment TEXT,
        is_exported INTEGER DEFAULT 0,
        complexity INTEGER DEFAULT 0
      )
    `);

}
/** 3. The body_embeddings table (SA4E-104: project_id + UNIQUE constraint). */
async function ensureBodyEmbeddingsTable(adapter: DatabaseAdapter): Promise<void> {
  await adapter.execAsync(`
      CREATE TABLE IF NOT EXISTS body_embeddings (
        id SERIAL PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        symbol_id INTEGER NOT NULL DEFAULT 0,
        chunk_index INTEGER NOT NULL DEFAULT 0,
        embedding BYTEA,
        token_count INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(project_id, symbol_id, chunk_index)
      )
    `);
  // SA4E-104: Add project_id column if table already exists without it
  await safeExec(adapter, `ALTER TABLE body_embeddings ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT ''`);
  await safeExec(adapter, `ALTER TABLE body_embeddings ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  // SA4E-104: Create UNIQUE constraint for upsert ON CONFLICT clause
  await safeExec(adapter, `CREATE UNIQUE INDEX IF NOT EXISTS idx_body_embeddings_upsert ON body_embeddings(project_id, symbol_id, chunk_index)`);
}
