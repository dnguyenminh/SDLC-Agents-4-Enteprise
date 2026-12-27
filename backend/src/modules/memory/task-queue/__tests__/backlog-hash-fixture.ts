/**
 * SA4E-468 R7 — the shared fixture of the R7 tests.
 *
 * REAL SQL against an in-memory SQLite — the partial unique index
 * `idx_pending_tasks_dedupe` is created for real, so a unique violation is a
 * REAL one (never a mocked error).
 *
 * The fixture is SHARED by the R7 suites (the runner / the report / the
 * failures / the probe) — the schema and the helpers live here exactly once.
 */
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';

/** The schema of the R7 tests — the table + the REAL partial unique index. */
export const HASH_SCHEMA = `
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
    dead_lettered_at TEXT,
    content_hash TEXT DEFAULT '',
    next_attempt_at TEXT,
    error_class TEXT
  );
  CREATE UNIQUE INDEX idx_pending_tasks_dedupe
    ON pending_tasks(entry_id, task_type, content_hash)
    WHERE content_hash <> '' AND status IN ('PENDING', 'PROCESSING');
`;

/** The payload A — the canonical payload of a collision. */
export const PAYLOAD_A = JSON.stringify({ symbolId: 7, symbolName: 'SomeFlow' });
/** The payload B — a DIFFERENT canonical payload. */
export const PAYLOAD_B = JSON.stringify({ symbolId: 9, symbolName: 'OtherFlow' });

/** The fixture — the raw adapter + the async adapter. */
export interface HashFixture {
  db: SqliteAdapter;
  adapter: DatabaseAdapter;
}

/** Create the in-memory database + the schema. */
export async function createHashFixture(): Promise<HashFixture> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(HASH_SCHEMA);
  return { db, adapter: new SqliteDbAdapter(db as any) as never };
}

/** Insert a live row. */
export async function insertLive(
  db: SqliteAdapter,
  id: number,
  entryId: number,
  payload: string,
  taskType = 'CODE_ENRICHMENT',
  projectId = 'proj-A',
  contentHash = '',
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, project_id, content_hash)
     VALUES (?, ?, ?, 'PENDING', ?, ?, ?)`,
    [id, taskType, entryId, payload, projectId, contentHash],
  );
}

/** The whole row — the contract is asserted on the persisted row. */
export async function rowOf(db: SqliteAdapter, id: number): Promise<Record<string, unknown>> {
  return await db.get('SELECT * FROM pending_tasks WHERE id = ?', [id]) as unknown as Record<string, unknown>;
}

/** The number of rows of the table — the invariant of R7‑4. */
export async function rowCountOf(db: SqliteAdapter): Promise<number> {
  const row = await db.get('SELECT COUNT(*) AS c FROM pending_tasks') as { c: number };
  return row.c;
}
