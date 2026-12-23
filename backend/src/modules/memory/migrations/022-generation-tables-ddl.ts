/**
 * Migration 022 DDL — generation tables (SA4E-462, TDD §4.1).
 *
 * `generation_citations` is the per-answer citation audit trail (§7.6) and
 * `generation_jobs` carries the OI-07 async job lifecycle (§6.4). The
 * `owner_sub` column is the §7.2 security requirement (owner-bound status
 * reads, 404 on mismatch) — an additive extension of the §4.1 sketch.
 *
 * Dual dialect: PostgreSQL keeps the §4.1 UUID/JSONB/TIMESTAMPTZ types; SQLite
 * uses TEXT ids (app-generated uuid), TEXT JSON payloads and datetime defaults
 * — same tables, same indexes, same forward-only contract (NO rollback —
 * `GENERATION_ROLLBACK_NOT_SUPPORTED`; recovery = a corrective migration with
 * a NEW ledger version).
 */

export type GenerationMigrationEngine = 'sqlite' | 'postgresql';

/** The controlled version of migration 022 (the ledger `version`). */
export const GENERATION_TABLES_VERSION = 22;

/** The controlled name of migration 022 (the ledger `name`). */
export const GENERATION_TABLES_NAME = 'generation_tables';

/** The canonical ordered statement list of version 022 — PostgreSQL. */
export const POSTGRES_VERSION_22_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS generation_citations (
      id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      generation_id  UUID NOT NULL,
      entry_id       TEXT NOT NULL,
      chunk_id       TEXT,
      source_file    TEXT,
      page_number    INTEGER,
      quote          TEXT NOT NULL,
      citation_index INTEGER NOT NULL,
      project_id     TEXT NOT NULL,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  'CREATE INDEX IF NOT EXISTS idx_gen_citations_generation ON generation_citations (generation_id)',
  'CREATE INDEX IF NOT EXISTS idx_gen_citations_project ON generation_citations (project_id, created_at DESC)',
  `CREATE TABLE IF NOT EXISTS generation_jobs (
      id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      status       TEXT NOT NULL DEFAULT 'pending',
      query        TEXT NOT NULL,
      project_id   TEXT NOT NULL,
      actor        TEXT NOT NULL,
      owner_sub    TEXT,
      result       JSONB,
      error        JSONB,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      completed_at TIMESTAMPTZ
    )`,
  'CREATE INDEX IF NOT EXISTS idx_gen_jobs_project ON generation_jobs (project_id, created_at DESC)',
];

/**
 * The canonical ordered statement list of version 022 — SQLite.
 * `result`/`error` hold JSON text; ids are app-generated uuid strings.
 */
export const SQLITE_VERSION_22_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS generation_citations (
      id             TEXT PRIMARY KEY,
      generation_id  TEXT NOT NULL,
      entry_id       TEXT NOT NULL,
      chunk_id       TEXT,
      source_file    TEXT,
      page_number    INTEGER,
      quote          TEXT NOT NULL,
      citation_index INTEGER NOT NULL,
      project_id     TEXT NOT NULL,
      created_at     TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  'CREATE INDEX IF NOT EXISTS idx_gen_citations_generation ON generation_citations (generation_id)',
  'CREATE INDEX IF NOT EXISTS idx_gen_citations_project ON generation_citations (project_id, created_at DESC)',
  `CREATE TABLE IF NOT EXISTS generation_jobs (
      id           TEXT PRIMARY KEY,
      status       TEXT NOT NULL DEFAULT 'pending',
      query        TEXT NOT NULL,
      project_id   TEXT NOT NULL,
      actor        TEXT NOT NULL,
      owner_sub    TEXT,
      result       TEXT,
      error        TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    )`,
  'CREATE INDEX IF NOT EXISTS idx_gen_jobs_project ON generation_jobs (project_id, created_at DESC)',
];

/** The version-022 statements of one engine. */
export function buildVersion22Statements(engine: GenerationMigrationEngine): readonly string[] {
  return engine === 'postgresql'
    ? POSTGRES_VERSION_22_STATEMENTS
    : SQLITE_VERSION_22_STATEMENTS;
}

/**
 * The canonical ordered statement list whose sha256 is the ledger checksum
 * of version 022 (same contract as `buildCanonicalVersion20Statements`).
 */
export function buildCanonicalVersion22Statements(engine: GenerationMigrationEngine): readonly string[] {
  return buildVersion22Statements(engine);
}
