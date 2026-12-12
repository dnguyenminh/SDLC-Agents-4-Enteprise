/**
 * SA4E-445 — PostgreSQL parity for Migration V9 (idempotent DDL).
 *
 * Adds `file_content` (DB-backed read_code_block body store) to PostgreSQL so
 * decoupled deployments can read the source body from the DB instead of the
 * backend filesystem. Mirrors migration-v9.ts (SQLite).
 *
 * Every statement is idempotent (IF NOT EXISTS) so repeated startup runs are
 * safe no-ops.
 */

export const V9_PG_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS file_content (
     sfr_id       TEXT PRIMARY KEY REFERENCES source_file_revision(id),
     content      TEXT NOT NULL,
     line_count   INTEGER,
     content_hash TEXT,
     updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS idx_file_content_hash ON file_content(content_hash)`,
];

/** Apply V9 PostgreSQL additive statements sequentially (idempotent). */
export async function applyMigrationV9Pg(exec: (sql: string) => Promise<unknown>): Promise<void> {
  for (const ddl of V9_PG_DDL) {
    await exec(ddl);
  }
}