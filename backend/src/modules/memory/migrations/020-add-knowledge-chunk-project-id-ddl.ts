/**
 * Migration 020 DDL — `project_id` predicate column on `knowledge_chunk_vector`.
 *
 * SA4E-461 Wave 2 / AC2.6 (TDD §3.2, §4.2–§4.3). The column enables the
 * fail-closed project predicate of the hybrid vector leg WITHOUT a JOIN on
 * the brute-force exact-scan path (BR-W2-13), with SQLite/PG parity.
 *
 * Every statement is additive and forward-only — there is NO rollback
 * (`KB_CHUNK_ROLLBACK_NOT_SUPPORTED`). Recovery = a corrective migration with
 * a NEW ledger version.
 *
 * PostgreSQL order (TDD §4.2): nullable column first (avoids the full-table
 * rewrite lock of a direct SET NOT NULL) -> backfill from the owning chunk
 * (`knowledge_chunk.project_id` is NOT NULL per the 010 DDL, so the backfill
 * is total; any un-backfillable row makes SET NOT NULL fail LOUD) -> index.
 *
 * SQLite (TDD §4.3): column-probe at apply time (no `ADD COLUMN IF NOT
 * EXISTS`), backfill, index. SQLite has no `ALTER COLUMN SET NOT NULL` — the
 * NOT NULL guarantee is enforced by (a) the write-path stamp, (b) the
 * post-apply completeness check (0 NULL rows) and (c) the read-only
 * reconciler (drift => KB_CHUNK_SCHEMA_MISMATCH).
 *
 * `knowledge_entries` is deliberately NOT touched — its `project_id` column
 * already exists (MigrationRunner.ts) and is indexed (DISC-H1).
 */

export type ChunkMigrationEngine = 'sqlite' | 'postgresql';

/** The controlled version of migration 020 (the ledger `version`). */
export const CHUNK_VECTOR_PROJECT_VERSION = 20;

/** The controlled name of migration 020 (the ledger `name`). */
export const CHUNK_VECTOR_PROJECT_NAME = 'add_knowledge_chunk_project_id';

/** The predicate index added by this version (IX-6/IX-7, FSD §4.2.5). */
export const CHUNK_VECTOR_PROJECT_INDEX = 'idx_kcv_project_id';

/** The canonical ordered statement list of version 020 — PostgreSQL. */
export const POSTGRES_VERSION_20_STATEMENTS: readonly string[] = [
  'ALTER TABLE knowledge_chunk_vector ADD COLUMN IF NOT EXISTS project_id TEXT',
  `UPDATE knowledge_chunk_vector kcv
     SET project_id = kc.project_id
    FROM knowledge_chunk kc
   WHERE kc.id = kcv.chunk_id
     AND kcv.project_id IS NULL`,
  'ALTER TABLE knowledge_chunk_vector ALTER COLUMN project_id SET NOT NULL',
  'CREATE INDEX IF NOT EXISTS idx_kcv_project_id ON knowledge_chunk_vector(project_id)',
];

/**
 * The canonical ordered statement list of version 020 — SQLite.
 *
 * The ADD COLUMN statement is column-probe filtered at apply time (pattern
 * migration 009/010). No SET NOT NULL: the constraint is enforced by the
 * write-path stamp + post-check + reconciler (TDD §4.3).
 */
export const SQLITE_VERSION_20_STATEMENTS: readonly string[] = [
  'ALTER TABLE knowledge_chunk_vector ADD COLUMN project_id TEXT',
  `UPDATE knowledge_chunk_vector
     SET project_id = (SELECT kc.project_id FROM knowledge_chunk kc
                        WHERE kc.id = knowledge_chunk_vector.chunk_id)
   WHERE project_id IS NULL`,
  'CREATE INDEX IF NOT EXISTS idx_kcv_project_id ON knowledge_chunk_vector(project_id)',
];

/** The version-020 statements of one engine. */
export function buildVersion20Statements(engine: ChunkMigrationEngine): readonly string[] {
  return engine === 'postgresql'
    ? POSTGRES_VERSION_20_STATEMENTS
    : SQLITE_VERSION_20_STATEMENTS;
}

/**
 * The canonical ordered statement list whose sha256 is the ledger checksum
 * of version 020 — deterministic per engine, independent of the live
 * catalogue (same contract as `buildCanonicalVersion10Statements`).
 */
export function buildCanonicalVersion20Statements(engine: ChunkMigrationEngine): readonly string[] {
  return buildVersion20Statements(engine);
}

/**
 * Parse `ALTER TABLE <t> ADD COLUMN <c> ...` — `null` for other statements.
 * (SA4E-461 size gate: moved here from the apply module — same regex/semantics.)
 */
export function parseAlterColumn(statement: string): { table: string; column: string } | null {
  const match = /^ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(\w+)/i.exec(statement.trim());
  return match ? { table: match[1], column: match[2] } : null;
}
