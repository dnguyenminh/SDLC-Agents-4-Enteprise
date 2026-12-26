/**
 * SA4E-479 — read-only, cross-engine schema probes used by the console executors.
 * PostgreSQL probes are scoped to `current_schema()` so a throw-away UAT schema never sees `public`.
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../../../../database/dialect/DialectHelper.js';
import type { LedgerSnapshotRow } from '../../models/PlanRecord.js';

/** Does the table exist in the current schema? */
export async function tableExists(db: DatabaseAdapter, table: string): Promise<boolean> {
  const rows = await db.allAsync(new DialectHelper(db.getEngine()).tableExistsQuery(table));
  return rows.length > 0;
}

/** Column names of the table ([] when the table is missing). */
export async function columnsOf(db: DatabaseAdapter, table: string): Promise<Set<string>> {
  if (!(await tableExists(db, table))) return new Set();
  const rows = await db.allAsync<{ name: string }>(new DialectHelper(db.getEngine()).columnExistsQuery(table));
  return new Set(rows.map((r) => r.name));
}

/** Does the named index exist (current schema on PostgreSQL)? */
export async function indexExists(db: DatabaseAdapter, name: string): Promise<boolean> {
  const sql = db.getEngine() === 'postgresql'
    ? 'SELECT COUNT(*) AS cnt FROM pg_indexes WHERE indexname = ? AND schemaname = current_schema()'
    : "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name = ?";
  const row = await db.getAsync<{ cnt: number | string }>(sql, [name]);
  return Number(row?.cnt ?? 0) > 0;
}

/** The ledger rows of the given versions ([] when `kb_schema_ledger` does not exist). */
export async function readLedger(db: DatabaseAdapter, versions: readonly number[]): Promise<LedgerSnapshotRow[]> {
  if (versions.length === 0 || !(await tableExists(db, 'kb_schema_ledger'))) return [];
  const marks = versions.map(() => '?').join(', ');
  const rows = await db.allAsync<{ version: number; checksum: string; applied_at: unknown }>(
    `SELECT version, checksum, applied_at FROM kb_schema_ledger WHERE version IN (${marks}) ORDER BY version`, [...versions]);
  return rows.map((r) => ({ version: Number(r.version), checksum: String(r.checksum), applied_at: String(r.applied_at) }));
}
