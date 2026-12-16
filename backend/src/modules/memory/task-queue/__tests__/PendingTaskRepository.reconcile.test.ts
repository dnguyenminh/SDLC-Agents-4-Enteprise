/**
 * SA4E-468 — the dead-letter-safe `reconcileOrphans` (TDD §6.3, N5).
 *
 * Traces: the SM Q-2 rule ("dead-letter, KHÔNG xoá") — the orphan
 * reconciliation must NEVER delete a dead-lettered row, and it must FAIL
 * CLOSED when the marker column is missing.
 *
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { PendingTaskRepository } from '../PendingTaskRepository.js';
import { TaskStatus } from '../models.js';

const SCHEMA = `
  CREATE TABLE knowledge_entries (id INTEGER PRIMARY KEY);
  CREATE TABLE symbols (id INTEGER PRIMARY KEY);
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

let db: SqliteAdapter;
let repo: PendingTaskRepository;

async function insertTask(
  id: number, taskType: string, entryId: number, status: string, deadLettered = false,
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, dead_lettered_at)
     VALUES (?, ?, ?, ?, '{}', ?)`,
    [id, taskType, entryId, status, deadLettered ? '2026-12-17T00:00:00Z' : null],
  );
}

async function count(): Promise<number> {
  const row = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
  return row.c;
}

beforeEach(async () => {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(SCHEMA);
  await db.run(`INSERT INTO knowledge_entries (id) VALUES (1)`);
  await db.run(`INSERT INTO symbols (id) VALUES (1)`);
  repo = new PendingTaskRepository(new SqliteDbAdapter(db as any) as never);
});

describe('reconcileOrphans — the dead-lettered rows are RETAINED', () => {
  it('deletes the orphan rows but KEEPS the dead-lettered ones', async () => {
    await insertTask(1, 'TAG_ENRICHMENT', 999, TaskStatus.FAILED);
    await insertTask(2, 'TAG_ENRICHMENT', 999, TaskStatus.FAILED, true);
    await insertTask(3, 'CODE_ENRICHMENT', 999, TaskStatus.FAILED);
    await insertTask(4, 'CODE_ENRICHMENT', 999, TaskStatus.FAILED, true);

    const deleted = await repo.reconcileOrphans();

    expect(deleted).toBe(2);
    expect(await count()).toBe(2);
    const remaining = await db.all(`SELECT id FROM pending_tasks ORDER BY id`) as { id: number }[];
    expect(remaining.map((r) => r.id)).toEqual([2, 4]);
  });

  it('keeps a dead-lettered row even when its status is COMPLETED', async () => {
    await insertTask(1, 'TAG_ENRICHMENT', 999, TaskStatus.COMPLETED, true);

    expect(await repo.reconcileOrphans()).toBe(0);
    expect(await count()).toBe(1);
  });

  it('keeps the rows whose entry still exists', async () => {
    await insertTask(1, 'TAG_ENRICHMENT', 1, TaskStatus.FAILED);
    await insertTask(2, 'CODE_ENRICHMENT', 1, TaskStatus.FAILED);

    expect(await repo.reconcileOrphans()).toBe(0);
    expect(await count()).toBe(2);
  });
});

describe('reconcileOrphans — the fail-closed path', () => {
  it('deletes NOTHING when the dead_lettered_at marker column is missing', async () => {
    await insertTask(1, 'TAG_ENRICHMENT', 999, TaskStatus.FAILED);
    await db.exec(`ALTER TABLE pending_tasks DROP COLUMN dead_lettered_at`);

    const deleted = await repo.reconcileOrphans();

    expect(deleted).toBe(0);
    expect(await count()).toBe(1);
  });
});
