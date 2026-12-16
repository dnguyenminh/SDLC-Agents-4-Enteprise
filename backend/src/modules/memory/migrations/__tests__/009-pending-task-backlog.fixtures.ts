/**
 * SA4E-468 — the shared fixtures of the 009 migration tests.
 *
 * REAL SQL against an in-memory SQLite — the migration is executed against a
 * live schema, not a mock.
 */
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';

export const BASE_SCHEMA = `
  CREATE TABLE pending_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_type TEXT NOT NULL,
    entry_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    payload TEXT NOT NULL DEFAULT '{}',
    error TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3,
    project_id TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT,
    dead_lettered_at TEXT
  );
`;

/** A fresh in-memory SQLite + the adapter the migration consumes. */
export async function createMigrationDb(): Promise<{
  db: SqliteAdapter; adapter: DatabaseAdapter;
}> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(BASE_SCHEMA);
  return { db, adapter: new SqliteDbAdapter(db as any) as never };
}

/** Insert a task row with an explicit id. */
export async function insertTask(
  db: SqliteAdapter, id: number, status: string, payload: string,
  entryId = 1, taskType = 'CODE_ENRICHMENT',
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload)
     VALUES (?, ?, ?, ?, ?)`,
    [id, taskType, entryId, status, payload],
  );
}

/** The columns of the live `pending_tasks` table. */
export async function columns(db: SqliteAdapter): Promise<string[]> {
  const rows = await db.all(`PRAGMA table_info('pending_tasks')`) as { name: string }[];
  return rows.map((row) => row.name);
}

/** The names of the indexes of the live `pending_tasks` table. */
export async function indexes(db: SqliteAdapter): Promise<string[]> {
  const rows = await db.all(
    `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'pending_tasks'`,
  ) as { name: string }[];
  return rows.map((row) => row.name);
}
