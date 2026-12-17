/**
 * SA4E-468 — the shared fixture of the dead-letter contract tests.
 *
 * REAL SQL against an in-memory SQLite — the same pattern as
 * PendingTaskRepository.retry.test.ts / .purge.test.ts.
 *
 * The fixture is SHARED by the two suites: the pure decision
 * (`dead-letter.test.ts`) and the write contract (`dead-letter-write.test.ts`).
 */
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';

/** The core `pending_tasks` columns (migration 003 + 006). */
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
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT
  );
`;

/** The backlog columns — `009-pending-task-backlog` (SA4E-468 slice C). */
export const BACKLOG_COLUMNS = ['content_hash TEXT', 'next_attempt_at TEXT', 'error_class TEXT'];

/** The dead-letter marker — migration 003 (the column already exists). */
export const MARKER_COLUMN = 'dead_lettered_at TEXT';

/** The live database of the fixture. */
export interface DeadLetterFixture {
  db: SqliteAdapter;
  adapter: DatabaseAdapter;
}

/** Build the live schema: the backlog columns and the marker are optional. */
export async function createDeadLetterDb(
  options: { backlog?: boolean; marker?: boolean } = {},
): Promise<DeadLetterFixture> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(BASE_SCHEMA);
  const columns = options.backlog ? BACKLOG_COLUMNS : [];
  for (const column of [...columns, ...(options.marker === false ? [] : [MARKER_COLUMN])]) {
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN ${column}`);
  }
  return { db, adapter: new SqliteDbAdapter(db as any) as never };
}

/** Insert a task row. */
export async function insertTask(
  db: SqliteAdapter, id: number, status: string, error: string | null = null,
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error)
     VALUES (?, 'CODE_ENRICHMENT', 1, ?, '{}', ?)`,
    [id, status, error],
  );
}

/** The whole row — the dead-letter contract is asserted on the persisted row. */
export async function readTask(db: SqliteAdapter, id: number): Promise<Record<string, unknown>> {
  const row = await db.get(`SELECT * FROM pending_tasks WHERE id = ?`, [id]);
  return row as unknown as Record<string, unknown>;
}
