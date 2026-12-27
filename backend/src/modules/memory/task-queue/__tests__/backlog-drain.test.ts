/**
 * SA4E-468 — the bounded, resumable backlog drain (TDD §8.2-§8.4, N7).
 *
 * Traces: the runner is bounded (500 rows per pass), project-scoped,
 * RESUMABLE (the state lives on the rows) and IDEMPOTENT (a second run
 * re-queues nothing). The PLAN is READ-ONLY — zero writes.
 *
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { planBacklogDrain, runBacklogDrain } from '../backlog-drain.js';
import { TaskStatus } from '../models.js';

const SCHEMA = `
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
`;

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

async function insertFailed(id: number, error: string, projectId = 'proj-A'): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error, retry_count, project_id)
     VALUES (?, 'CODE_ENRICHMENT', ?, 'FAILED', '{}', ?, 3, ?)`,
    [id, id, error, projectId],
  );
}

async function countByStatus(status: string): Promise<number> {
  const row = await db.get(
    `SELECT COUNT(*) AS c FROM pending_tasks WHERE status = ?`, [status],
  ) as { c: number };
  return row.c;
}

beforeEach(async () => {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(SCHEMA);
  adapter = new SqliteDbAdapter(db as any) as never;
});

describe('planBacklogDrain — the READ-ONLY plan', () => {
  it('measures the backlog without touching a single row', async () => {
    await insertFailed(1, 'fetch failed');
    await insertFailed(2, 'symbol_not_found: 2');

    const report = await planBacklogDrain(adapter, { projectScope: 'proj-A' });

    expect(report.mode).toBe('PLAN');
    expect(report.requeued).toBe(0);
    expect(report.deadLettered).toBe(0);
    expect(report.failedByClass).toMatchObject({ network: 1, symbol_not_found: 1 });
    expect(await countByStatus(TaskStatus.FAILED)).toBe(2);
  });

  it('never crosses the project boundary', async () => {
    await insertFailed(1, 'fetch failed', 'proj-A');
    await insertFailed(2, 'fetch failed', 'proj-B');

    const report = await planBacklogDrain(adapter, { projectScope: 'proj-A' });

    expect(report.failedByClass.network).toBe(1);
  });
});

describe('runBacklogDrain — the bounded, resumable run', () => {
  it('re-queues the transient rows and dead-letters the terminal ones', async () => {
    await insertFailed(1, 'fetch failed');
    await insertFailed(2, 'symbol_not_found: 2');

    const report = await runBacklogDrain(adapter, { projectScope: 'proj-A' });

    expect(report.mode).toBe('APPLY');
    expect(report.requeued).toBe(1);
    expect(report.deadLettered).toBe(1);
    expect(await countByStatus(TaskStatus.PENDING)).toBe(1);
    expect(await countByStatus(TaskStatus.FAILED)).toBe(1);
  });

  it('is IDEMPOTENT — a second run re-queues nothing', async () => {
    await insertFailed(1, 'fetch failed');
    await insertFailed(2, 'symbol_not_found: 2');

    await runBacklogDrain(adapter, { projectScope: 'proj-A' });
    const second = await runBacklogDrain(adapter, { projectScope: 'proj-A' });

    expect(second.requeued).toBe(0);
    expect(second.deadLettered).toBe(0);
  });

  it('is BOUNDED — the limit caps the number of processed rows', async () => {
    for (let i = 1; i <= 5; i++) await insertFailed(i, 'fetch failed');

    const report = await runBacklogDrain(adapter, { projectScope: 'proj-A', limit: 2, batchSize: 2 });

    expect(report.requeued).toBe(2);
    expect(await countByStatus(TaskStatus.PENDING)).toBe(2);
  });

  it('is RESUMABLE — the next pass continues where the previous stopped', async () => {
    for (let i = 1; i <= 5; i++) await insertFailed(i, 'fetch failed');

    const first = await runBacklogDrain(adapter, { projectScope: 'proj-A', limit: 2, batchSize: 2 });
    const second = await runBacklogDrain(adapter, { projectScope: 'proj-A', limit: 2, batchSize: 2 });

    expect(first.requeued).toBe(2);
    expect(second.requeued).toBe(2);
    expect(await countByStatus(TaskStatus.PENDING)).toBe(4);
  });

  it('does NOT re-queue a context_overflow row unless the fix is deployed', async () => {
    await insertFailed(1, 'OpenAI error: 400 maximum context length');

    const withoutFix = await runBacklogDrain(adapter, { projectScope: 'proj-A' });
    expect(withoutFix.requeued).toBe(0);
    expect(withoutFix.skippedContextOverflow).toBe(1);

    const withFix = await runBacklogDrain(adapter, {
      projectScope: 'proj-A', allowContextOverflow: true,
    });
    expect(withFix.requeued).toBe(1);
  });

  it('respects the task-type scope', async () => {
    await db.run(
      `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error, retry_count, project_id)
       VALUES (1, 'VECTOR_EMBEDDING', 1, 'FAILED', '{}', 'fetch failed', 3, 'proj-A')`,
    );

    const report = await runBacklogDrain(adapter, { projectScope: 'proj-A' });

    expect(report.requeued).toBe(0);
    expect(await countByStatus(TaskStatus.FAILED)).toBe(1);
  });
});
