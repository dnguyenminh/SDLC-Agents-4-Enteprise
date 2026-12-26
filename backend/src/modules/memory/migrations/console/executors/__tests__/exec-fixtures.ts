/**
 * SA4E-479 FEAT-002 — shared fixtures of the executor tests: ExecContext builders for SQLite and
 * a PostgreSQL throw-away schema, a recording JobSink and the base tables the migrations alter.
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import type { ExecContext, JobSink, PgQueryClient } from '../../models/ExecutorContract.js';

/** A sink that records progress and log lines. */
export function memSink(): JobSink & { lines: string[]; progress_: Array<[number, number]> } {
  const lines: string[] = [];
  const progress_: Array<[number, number]> = [];
  return { lines, progress_, log: (l) => lines.push(l), progress: (d, t) => progress_.push([d, t]) };
}

/** ExecContext over an in-memory SQLite adapter. */
export function sqliteCtx(db: DatabaseAdapter, signal: AbortSignal = new AbortController().signal): ExecContext {
  return {
    db, connection: null, signal, env: { KB_CHUNK_APPLIED_BY: 'feat-002-test', KB_CHUNK_BACKUP_REF: 'test-backup' },
    target: { database: 'sqlite', engine: 'sqlite', pgvector: null, isProduction: false },
  };
}

/** ExecContext over a PostgreSQL fixture schema (the synthetic env of a UAT apply). */
export function pgCtx(db: DatabaseAdapter, client: PgQueryClient, database: string, extraEnv: Record<string, string> = {}): ExecContext {
  return {
    db, connection: client, signal: new AbortController().signal,
    target: { database, engine: 'postgresql', pgvector: '0.8.0', isProduction: false },
    env: {
      KB_CHUNK_TARGET_DB: database, KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1',
      KB_CHUNK_APPLIED_BY: 'feat-002-it', KB_CHUNK_BACKUP_REF: 'it-backup',
      KB_VECTOR_TARGET_DB: database, KB_VECTOR_ALLOW_WRITE: '1', KB_VECTOR_BACKUP_VERIFIED: '1', ...extraEnv,
    },
  };
}

/** SQLite base tables touched by 009 / 011 and the ledger 022 writes into. */
export const SQLITE_BASE = [
  `CREATE TABLE pending_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, task_type TEXT NOT NULL, entry_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', payload TEXT NOT NULL DEFAULT '{}', error TEXT, retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3, project_id TEXT DEFAULT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT, completed_at TEXT, dead_lettered_at TEXT)`,
  `CREATE TABLE knowledge_graph_edges (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER NOT NULL, target_id INTEGER NOT NULL,
    relation TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0, metadata TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE kb_schema_ledger (version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL DEFAULT (datetime('now')),
    applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL, statement_count INTEGER NOT NULL, checksum TEXT NOT NULL)`,
];

/** PostgreSQL base tables (inside the fixture schema) the chunk / controlled migrations need. */
export const PG_BASE = [
  `CREATE TABLE IF NOT EXISTS pending_tasks (id SERIAL PRIMARY KEY, task_type TEXT NOT NULL, entry_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', payload TEXT NOT NULL DEFAULT '{}', error TEXT, retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3, priority INTEGER NOT NULL DEFAULT 0, project_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ, dead_lettered_at TIMESTAMPTZ)`,
  `CREATE TABLE IF NOT EXISTS knowledge_graph_edges (id SERIAL PRIMARY KEY, source_id INTEGER NOT NULL, target_id INTEGER NOT NULL,
    relation TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0, metadata TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE IF NOT EXISTS memory_audit (id SERIAL PRIMARY KEY, operation TEXT NOT NULL, entry_id INTEGER, session_id TEXT,
    agent_name TEXT, details TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE IF NOT EXISTS search_log (id SERIAL PRIMARY KEY, query TEXT NOT NULL, result_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  // A fixture-local ledger: without it the unqualified ledger SQL would resolve to public.kb_schema_ledger.
  `CREATE TABLE IF NOT EXISTS kb_schema_ledger (version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), applied_by TEXT NOT NULL, backup_ref TEXT NOT NULL,
    statement_count INTEGER NOT NULL, checksum TEXT NOT NULL)`,
];

/** Duplicate edges (011 keeps the lowest id). */
export const EDGE_SEED = [[1, 2, 'reference'], [1, 2, 'reference'], [1, 3, 'DISCUSSES']] as const;
