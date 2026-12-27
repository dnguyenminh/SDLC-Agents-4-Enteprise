/**
 * SA4E-468 — the fix batch after the UAT pilot (2026-12-17).
 *
 * Traces (the defects the SM measured on `sa4e_db_uat`):
 *   - R2 — the re-queue created a SECOND live row for the same
 *     `(entry_id, task_type)` ⇒ the worker enriched the same entry twice;
 *   - R3 — the re-queued rows kept a non-NULL `completed_at` while their
 *     status was PENDING (a terminal timestamp on a non-terminal row);
 *   - R4 — the re-queued rows kept `content_hash = ''` ⇒ the partial unique
 *     index could not protect them.
 *
 * REAL SQL against an in-memory SQLite — the same pattern as
 * PendingTaskRepository.requeue-class.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { PendingTaskRepository } from '../PendingTaskRepository.js';
import { TaskStatus } from '../models.js';
import { computeContentHash } from '../content-hash.js';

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

const PAYLOAD = JSON.stringify({ symbolId: 7, symbolName: 'SomeFlow' });

let db: SqliteAdapter;
let repo: PendingTaskRepository;

async function insertFailed(
  id: number, error: string, entryId = id, taskType = 'CODE_ENRICHMENT',
  payload = PAYLOAD, projectId = 'proj-A',
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error, retry_count, project_id, completed_at)
     VALUES (?, ?, ?, 'FAILED', ?, ?, 3, ?, '2026-01-01T00:00:00.000Z')`,
    [id, taskType, entryId, payload, error, projectId],
  );
}

async function insertLive(
  id: number, entryId: number, taskType = 'CODE_ENRICHMENT', projectId = 'proj-A',
): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, project_id)
     VALUES (?, ?, ?, 'PENDING', '{}', ?)`,
    [id, taskType, entryId, projectId],
  );
}

async function row(id: number): Promise<Record<string, unknown>> {
  return await db.get('SELECT * FROM pending_tasks WHERE id = ?', [id]) as unknown as Record<string, unknown>;
}

beforeEach(async () => {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(SCHEMA);
  repo = new PendingTaskRepository(new SqliteDbAdapter(db as any) as never);
});

describe('R2 — the LIVE-DUPLICATE guard', () => {
  it('SKIPS a row whose (entry_id, task_type) already has a LIVE row', async () => {
    await insertFailed(1, 'fetch failed', 100);
    await insertLive(2, 100);

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.requeued).toBe(0);
    expect(report.skippedDuplicateLive).toBe(1);
    expect((await row(1)).status).toBe(TaskStatus.FAILED);
    const live = await db.get(
      `SELECT COUNT(*) AS c FROM pending_tasks WHERE status IN ('PENDING','PROCESSING')`) as { c: number };
    expect(live.c).toBe(1);
  });

  it('does NOT block a row whose entry has a live row of ANOTHER task type', async () => {
    await insertFailed(1, 'fetch failed', 100, 'CODE_ENRICHMENT');
    await insertLive(2, 100, 'TAG_ENRICHMENT');

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.requeued).toBe(1);
    expect(report.skippedDuplicateLive).toBe(0);
    expect((await row(1)).status).toBe(TaskStatus.PENDING);
  });

  it('blocks a row whose entry has a live row of ANOTHER project (the dedupe key is not project-scoped)', async () => {
    // The dedupe key is `(entry_id, task_type, content_hash)` — NOT project
    // scoped. The worker claims ANY live row, so a live row of another
    // project for the same entry would enrich it a second time ⇒ the guard
    // must block it too.
    await insertFailed(1, 'fetch failed', 100, 'CODE_ENRICHMENT', PAYLOAD, 'proj-A');
    await insertLive(2, 100, 'CODE_ENRICHMENT', 'proj-B');

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.requeued).toBe(0);
    expect(report.skippedDuplicateLive).toBe(1);
    expect((await row(1)).status).toBe(TaskStatus.FAILED);
  });
});

describe('R3 — the re-queue clears the terminal markers', () => {
  it('sets completed_at to NULL — a PENDING row is not terminal', async () => {
    await insertFailed(1, 'fetch failed');

    await repo.retryAllFailed({ projectScope: 'proj-A' });

    const task = await row(1);
    expect(task.status).toBe(TaskStatus.PENDING);
    expect(task.completed_at).toBeNull();
    expect(task.started_at).toBeNull();
  });
});

describe('R4 — the re-queue writes the content hash (recipe A)', () => {
  it('writes the sha256 of the canonical payload', async () => {
    await insertFailed(1, 'fetch failed');

    await repo.retryAllFailed({ projectScope: 'proj-A' });

    const task = await row(1);
    expect(task.content_hash).toBe(computeContentHash(JSON.parse(PAYLOAD)));
    expect(String(task.content_hash)).toHaveLength(64);
  });

  it('keeps the EMPTY hash for an unparsable payload and COUNTS it', async () => {
    await insertFailed(1, 'fetch failed', 1, 'CODE_ENRICHMENT', '{not json');

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.requeued).toBe(1);
    expect(report.skippedUnhashable).toBe(1);
    expect((await row(1)).content_hash).toBe('');
  });
});

describe('R1 — the candidate window excludes the context_overflow rows', () => {
  it('leaves the context_overflow rows OUT of the window (the knob is OFF)', async () => {
    await insertFailed(1, 'OpenAI error: 400 maximum context length');
    await insertFailed(2, 'OpenAI error: 400 context_length_exceeded');
    await insertFailed(3, 'llm_timeout');

    const report = await repo.retryAllFailedDetailed({ projectScope: 'proj-A' });

    expect(report.window.actionable).toBe(1);
    expect(report.window.byClass).toMatchObject({ timeout: 1 });
    expect(report.skippedContextOverflow).toBe(2);
    expect(report.requeued).toBe(1);
    expect((await row(3)).status).toBe(TaskStatus.PENDING);
  });

  it('includes them once the knob is ON', async () => {
    await insertFailed(1, 'OpenAI error: 400 maximum context length');

    const report = await repo.retryAllFailedDetailed({
      projectScope: 'proj-A', allowContextOverflow: true,
    });

    expect(report.window.actionable).toBe(1);
    expect(report.skippedContextOverflow).toBe(0);
    expect(report.requeued).toBe(1);
  });
});
