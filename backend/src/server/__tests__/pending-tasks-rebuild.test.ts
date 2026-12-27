/**
 * SA4E-468 — the SQLite `pending_tasks` rebuild is COLUMN-AWARE (N6).
 *
 * The defect: the rebuild (it runs on EVERY startup) copied only a subset of
 * the columns, so `dead_lettered_at`, `error_message`, `updated_at`,
 * `claimed_at` and the three backlog columns were DROPPED on every restart —
 * the dead-letter marker silently vanished.
 *
 * The fix: the copy is driven by the LIVE column list, and the new table
 * carries the full column set.
 *
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import pino from 'pino';
import { SqliteAdapter } from '../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../../modules/memory/task-queue/SqliteDbAdapter.js';
import { rebuildPendingTasksWithoutFk } from '../HttpServerDbBootstrap.js';

const logger = pino({ level: 'silent' });

const LEGACY_SCHEMA = `
  CREATE TABLE pending_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_type TEXT NOT NULL,
    entry_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    payload TEXT,
    error TEXT,
    retry_count INTEGER DEFAULT 0,
    max_retries INTEGER DEFAULT 3,
    project_id TEXT,
    priority INTEGER DEFAULT 0,
    created_at TEXT,
    started_at TEXT,
    completed_at TEXT
  );
`;

let db: SqliteAdapter;

async function columns(): Promise<string[]> {
  const rows = await db.all(`PRAGMA table_info('pending_tasks')`) as { name: string }[];
  return rows.map((row) => row.name);
}

beforeEach(async () => {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(LEGACY_SCHEMA);
});

describe('rebuildPendingTasksWithoutFk — the column-aware copy', () => {
  it('keeps the rows of a LEGACY table (the missing columns are not referenced)', async () => {
    await db.run(
      `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error)
       VALUES (1, 'CODE_ENRICHMENT', 7, 'FAILED', '{}', 'symbol_not_found: 7')`,
    );

    await rebuildPendingTasksWithoutFk(new SqliteDbAdapter(db as any) as never, logger);

    const row = await db.get(`SELECT * FROM pending_tasks WHERE id = 1`) as Record<string, unknown>;
    expect(row).toBeDefined();
    expect(row.status).toBe('FAILED');
    expect(row.error).toBe('symbol_not_found: 7');
  });

  it('keeps the dead_lettered_at marker of a modern table', async () => {
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN dead_lettered_at TEXT`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN error_message TEXT`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN updated_at TEXT`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN claimed_at TEXT`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN content_hash TEXT DEFAULT ''`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN next_attempt_at TEXT`);
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN error_class TEXT`);
    await db.run(
      `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, dead_lettered_at, error_class)
       VALUES (1, 'CODE_ENRICHMENT', 7, 'FAILED', '{}', '2026-12-17T00:00:00Z', 'symbol_not_found')`,
    );

    await rebuildPendingTasksWithoutFk(new SqliteDbAdapter(db as any) as never, logger);

    const row = await db.get(`SELECT * FROM pending_tasks WHERE id = 1`) as Record<string, unknown>;
    expect(row.dead_lettered_at).toBe('2026-12-17T00:00:00Z');
    expect(row.error_class).toBe('symbol_not_found');
  });

  it('creates the new table with the FULL column set', async () => {
    await rebuildPendingTasksWithoutFk(new SqliteDbAdapter(db as any) as never, logger);

    const cols = await columns();
    for (const expected of [
      'error_message', 'updated_at', 'claimed_at', 'dead_lettered_at',
      'content_hash', 'next_attempt_at', 'error_class',
    ]) {
      expect(cols).toContain(expected);
    }
  });

  it('is idempotent — a second rebuild keeps the rows', async () => {
    await db.run(
      `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload)
       VALUES (1, 'CODE_ENRICHMENT', 7, 'PENDING', '{}')`,
    );
    const adapter = new SqliteDbAdapter(db as any) as never;

    await rebuildPendingTasksWithoutFk(adapter, logger);
    await rebuildPendingTasksWithoutFk(adapter, logger);

    const count = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
    expect(count.c).toBe(1);
  });
});
