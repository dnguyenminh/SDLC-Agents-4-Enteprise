/**
 * SA4E-468 — the class-gated re-queue (TDD §6.5, §4.4).
 *
 * Traces: TDD §6.5 (the re-queue is driven by the ERROR CLASS), TDD §4.1-§4.3
 * (the classification), TDD §7.2.2 (the backoff gate), TDD §7.3.2 (the
 * dead-letter marker), the SM Q-2 rule ("dead-letter, KHÔNG xoá").
 *
 * REAL SQL against an in-memory SQLite — the same pattern as
 * PendingTaskRepository.retry.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { PendingTaskRepository } from '../PendingTaskRepository.js';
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
let repo: PendingTaskRepository;

async function insertTask(
  id: number, error: string | null, projectId = 'proj-A', taskType = 'CODE_ENRICHMENT',
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error, retry_count, project_id)
     VALUES (?, ?, ?, 'FAILED', '{}', ?, 3, ?)`,
    [id, taskType, id, error, projectId],
  );
}

async function row(id: number): Promise<Record<string, unknown>> {
  return await db.get(`SELECT * FROM pending_tasks WHERE id = ?`, [id]) as unknown as Record<string, unknown>;
}

beforeEach(async () => {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(SCHEMA);
  repo = new PendingTaskRepository(new SqliteDbAdapter(db as any) as never);
});

describe('retryAllFailed — the terminal rows are DEAD-LETTERED, never re-queued', () => {
  it('marks a symbol_not_found row as dead-lettered and KEEPS it', async () => {
    await insertTask(1, 'symbol_not_found: 999');

    const requeued = await repo.retryAllFailed({ projectScope: 'proj-A' });

    expect(requeued).toBe(0);
    const task = await row(1);
    expect(task.status).toBe(TaskStatus.FAILED);
    expect(task.dead_lettered_at).toBeTruthy();
    expect(task.error_class).toBe('symbol_not_found');
    expect(task.error).toBe('symbol_not_found: 999');
  });

  it('dead-letters EVERY terminal class (auth / budget / invalid_payload)', async () => {
    await insertTask(1, 'llm_auth: 401 unauthorized');
    await insertTask(2, 'budget_error: max_reduce_rounds');
    await insertTask(3, 'invalid_payload: missing field');

    const requeued = await repo.retryAllFailed({ projectScope: 'proj-A' });

    expect(requeued).toBe(0);
    for (const id of [1, 2, 3]) {
      expect((await row(id)).dead_lettered_at).toBeTruthy();
      expect((await row(id)).status).toBe(TaskStatus.FAILED);
    }
  });

  it('NEVER deletes a dead-lettered row', async () => {
    await insertTask(1, 'symbol_not_found: 999');
    await repo.retryAllFailed({ projectScope: 'proj-A' });
    const count = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`) as { c: number };
    expect(count.c).toBe(1);
  });

  it('never re-queues an ALREADY dead-lettered row', async () => {
    await insertTask(1, 'symbol_not_found: 999');
    await repo.retryAllFailed({ projectScope: 'proj-A' });

    const second = await repo.retryAllFailed({ projectScope: 'proj-A' });

    expect(second).toBe(0);
    expect((await row(1)).status).toBe(TaskStatus.FAILED);
  });
});

describe('retryAllFailed — the transient rows are re-queued WITH the backoff', () => {
  it('re-queues a network error and sets the backoff gate', async () => {
    await insertTask(1, 'fetch failed');

    const requeued = await repo.retryAllFailed({ projectScope: 'proj-A' });

    expect(requeued).toBe(1);
    const task = await row(1);
    expect(task.status).toBe(TaskStatus.PENDING);
    expect(task.error).toBeNull();
    expect(task.retry_count).toBe(0);
    expect(task.error_class).toBe('network');
    expect(String(task.next_attempt_at)).toBeTruthy();
    expect(new Date(String(task.next_attempt_at)).getTime()).toBeGreaterThan(Date.now());
  });

  it('re-queues a provider 5xx and a timeout', async () => {
    await insertTask(1, 'OpenAI error: 502 Bad Gateway');
    await insertTask(2, 'llm_timeout');

    expect(await repo.retryAllFailed({ projectScope: 'proj-A' })).toBe(2);
  });
});

describe('retryAllFailed — the context_overflow rows wait for the fix', () => {
  it('does NOT re-queue a context_overflow row by default', async () => {
    await insertTask(1, 'OpenAI error: 400 maximum context length');

    const requeued = await repo.retryAllFailed({ projectScope: 'proj-A' });

    expect(requeued).toBe(0);
    const task = await row(1);
    expect(task.status).toBe(TaskStatus.FAILED);
    expect(task.dead_lettered_at).toBeNull();
    expect(task.next_attempt_at).toBeNull();
  });

  it('re-queues it WITHOUT a backoff once the fix is deployed', async () => {
    await insertTask(1, 'OpenAI error: 400 maximum context length');

    const requeued = await repo.retryAllFailed({
      projectScope: 'proj-A', allowContextOverflow: true,
    });

    expect(requeued).toBe(1);
    const task = await row(1);
    expect(task.status).toBe(TaskStatus.PENDING);
    expect(task.error_class).toBe('context_overflow');
    expect(task.next_attempt_at).toBeNull();
  });
});

describe('retryAllFailedDetailed — the per-class report', () => {
  it('counts the rows per error class', async () => {
    await insertTask(1, 'fetch failed');
    await insertTask(2, 'OpenAI error: 502 Bad Gateway');
    await insertTask(3, 'symbol_not_found: 1');

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.requeued).toBe(2);
    expect(report.deadLettered).toBe(1);
    expect(report.byClass).toMatchObject({ network: 1, provider_5xx: 1, symbol_not_found: 1 });
  });

  it('respects the task-type scope', async () => {
    await insertTask(1, 'fetch failed', 'proj-A', 'TAG_ENRICHMENT');
    await insertTask(2, 'fetch failed', 'proj-A', 'CODE_ENRICHMENT');

    const report = await repo.retryAllFailedDetailed({
      projectScope: 'proj-A', taskTypes: ['CODE_ENRICHMENT'],
    });

    expect(report.requeued).toBe(1);
    expect((await row(1)).status).toBe(TaskStatus.FAILED);
    expect((await row(2)).status).toBe(TaskStatus.PENDING);
  });
});
