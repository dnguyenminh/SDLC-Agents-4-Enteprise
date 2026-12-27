/**
 * SA4E-479 — ConsoleSchemaBootstrap: `migration_jobs` and `migration_backups` (TDD D6, section 9).
 * Plain CREATE TABLE IF NOT EXISTS at admin DB init, OUTSIDE any transaction. Not controlled migrations.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';

const JOBS_DDL = `CREATE TABLE IF NOT EXISTS migration_jobs (
  job_id TEXT PRIMARY KEY, migration_id TEXT NOT NULL, kind TEXT NOT NULL,
  state TEXT NOT NULL, plan_hash TEXT, database_name TEXT NOT NULL,
  user_id TEXT NOT NULL, backup_id TEXT, progress_done BIGINT, progress_total BIGINT,
  log_tail TEXT, error_code TEXT, started_at TEXT, ended_at TEXT)`;

const BACKUPS_DDL = `CREATE TABLE IF NOT EXISTS migration_backups (
  backup_id TEXT PRIMARY KEY, database_name TEXT NOT NULL, file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL, size_bytes BIGINT NOT NULL, taken_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL, mode TEXT NOT NULL, note TEXT)`;

/** Create the two console tables if missing. Errors propagate (no swallow). */
export async function ensureConsoleSchema(db: DatabaseAdapter): Promise<void> {
  await db.execAsync(JOBS_DDL);
  await db.execAsync(BACKUPS_DDL);
}

/**
 * The two console tables as idempotent DDL, consumed by the opt-in boot
 * auto-migrate hook (SA4E-479 `AUTO_MIGRATE_DDL`). Same statements as above.
 */
export function consoleIdempotentDdl(): readonly string[] {
  return [JOBS_DDL, BACKUPS_DDL];
}
