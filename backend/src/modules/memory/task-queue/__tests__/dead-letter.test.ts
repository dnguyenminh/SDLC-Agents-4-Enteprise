/**
 * SA4E-468 — the shared dead-letter contract (TDD §7.3, hotspot H-3).
 *
 * Traces: TDD §7.3.1 (status stays FAILED / the row is RETAINED / `dead_lettered_at` is the marker),
 * TDD §7.3.2 (`markDeadLettered` is the SINGLE source of truth — SA4E-467 imports it),
 * TDD §4.1-§4.3 (terminal ⇒ dead-letter now vs transient ⇒ retry with backoff).
 *
 * The contract tests run REAL SQL against an in-memory SQLite — the same
 * pattern as PendingTaskRepository.retry.test.ts / .purge.test.ts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { decideDeadLetter, markDeadLettered } from '../dead-letter.js';
import { TaskStatus } from '../models.js';

/** The core `pending_tasks` columns (migration 003 + 006). */
const BASE_SCHEMA = `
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
const BACKLOG_COLUMNS = ['content_hash TEXT', 'next_attempt_at TEXT', 'error_class TEXT'];

/** The dead-letter marker — migration 003 (the column already exists). */
const MARKER_COLUMN = 'dead_lettered_at TEXT';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

/** Build the live schema: the backlog columns and the marker are optional. */
async function createDb(options: { backlog?: boolean; marker?: boolean } = {}): Promise<void> {
  db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(BASE_SCHEMA);
  const columns = options.backlog ? BACKLOG_COLUMNS : [];
  for (const column of [...columns, ...(options.marker === false ? [] : [MARKER_COLUMN])]) {
    await db.exec(`ALTER TABLE pending_tasks ADD COLUMN ${column}`);
  }
  adapter = new SqliteDbAdapter(db as any) as never;
}

async function insertTask(id: number, status: string, error: string | null = null): Promise<void> {
  await db.run(
    `INSERT INTO pending_tasks (id, task_type, entry_id, status, payload, error)
     VALUES (?, 'CODE_ENRICHMENT', 1, ?, '{}', ?)`,
    [id, status, error],
  );
}

/** The whole row — the dead-letter contract is asserted on the persisted row. */
async function readTask(id: number): Promise<Record<string, unknown>> {
  const row = await db.get(`SELECT * FROM pending_tasks WHERE id = ?`, [id]);
  return row as unknown as Record<string, unknown>;
}

beforeEach(async () => {
  await createDb({ backlog: true });
});

describe('decideDeadLetter — the pure terminal / transient decision (TDD §4.1-§4.3)', () => {
  it('treats symbol_not_found as terminal ⇒ dead_letter', () => {
    const decision = decideDeadLetter('symbol_not_found: 999');
    expect(decision).toMatchObject({ errorClass: 'symbol_not_found', action: 'dead_letter', terminal: true });
    expect(decision.reason).toContain('symbols row');
  });

  it('treats network as transient ⇒ retry_with_backoff (never a dead-letter)', () => {
    expect(decideDeadLetter('fetch failed')).toMatchObject({
      errorClass: 'network', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a provider 5xx as transient ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('OpenAI error: 502 Bad Gateway')).toMatchObject({
      errorClass: 'provider_5xx', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a timeout as transient ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('llm_timeout')).toMatchObject({
      errorClass: 'timeout', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats the operator errors (auth / budget) as terminal ⇒ dead_letter', () => {
    expect(decideDeadLetter('llm_auth: 401 unauthorized').terminal).toBe(true);
    expect(decideDeadLetter('budget_error: max_reduce_rounds').terminal).toBe(true);
  });

  it('treats a context overflow as recoverable_after_fix ⇒ requeue_after_fix', () => {
    expect(decideDeadLetter('OpenAI error: 400 maximum context length')).toMatchObject({
      errorClass: 'context_overflow', action: 'requeue_after_fix', terminal: false,
    });
  });

  it('classifies an unrecognised error as unknown ⇒ retry_with_backoff', () => {
    expect(decideDeadLetter('something nobody has seen before')).toMatchObject({
      errorClass: 'unknown', action: 'retry_with_backoff', terminal: false,
    });
  });

  it('treats a null / empty error as unknown and never as terminal', () => {
    expect(decideDeadLetter(null)).toMatchObject({ errorClass: 'unknown', terminal: false });
    expect(decideDeadLetter(undefined)).toMatchObject({ errorClass: 'unknown', terminal: false });
    expect(decideDeadLetter('')).toMatchObject({ errorClass: 'unknown', terminal: false });
  });

  it('is pure — the same input always yields the same verdict', () => {
    expect(decideDeadLetter('symbol_not_found: 999')).toEqual(decideDeadLetter('symbol_not_found: 999'));
  });
});

describe('markDeadLettered — the shared write contract (TDD §7.3.2, H-3)', () => {
  it('RETAINS the row, keeps status FAILED and sets dead_lettered_at', async () => {
    await insertTask(1, TaskStatus.FAILED, 'symbol_not_found: 999');

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    const row = await readTask(1);
    expect(row).toBeDefined();
    expect(row.status).toBe(TaskStatus.FAILED);
    expect(row.dead_lettered_at).toBeTruthy();
    expect(row.error).toBe('symbol_not_found: 999');
    expect(row.error_class).toBe('symbol_not_found');
  });

  it('never DELETEs the row — the count is unchanged', async () => {
    await insertTask(1, TaskStatus.FAILED, 'symbol_not_found: 999');
    const before = await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`);

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    expect(await db.get(`SELECT COUNT(*) AS c FROM pending_tasks`)).toEqual(before);
  });

  it('keeps a non-FAILED task on the FAILED status (no 5th TaskStatus is introduced)', async () => {
    await insertTask(7, TaskStatus.PROCESSING, null);

    await markDeadLettered(adapter, 7, 'symbol_not_found', 'symbol_not_found: 999');

    expect((await readTask(7)).status).toBe(TaskStatus.FAILED);
    expect(Object.values(TaskStatus)).toEqual(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']);
  });

  it('clears next_attempt_at so the backoff gate never re-queues the task', async () => {
    await insertTask(1, TaskStatus.FAILED, 'symbol_not_found: 999');
    await db.run(`UPDATE pending_tasks SET next_attempt_at = '2099-01-01T00:00:00Z' WHERE id = ?`, [1]);
    expect((await readTask(1)).next_attempt_at).toBeTruthy();

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    expect((await readTask(1)).next_attempt_at).toBeNull();
  });

  it('works on the pre-009 schema — the marker is written even without error_class', async () => {
    await createDb();
    await insertTask(3, TaskStatus.FAILED, 'budget_error: max_reduce_rounds');

    await markDeadLettered(adapter, 3, 'budget', 'budget_error: max_reduce_rounds');

    const row = await readTask(3);
    expect(row.status).toBe(TaskStatus.FAILED);
    expect(row.dead_lettered_at).toBeTruthy();
    expect(row.error).toBe('budget_error: max_reduce_rounds');
  });

  it('fails closed when the dead_lettered_at marker column is missing', async () => {
    await createDb({ marker: false });
    await insertTask(4, TaskStatus.FAILED, 'symbol_not_found: 999');

    await expect(markDeadLettered(adapter, 4, 'symbol_not_found', 'symbol_not_found: 999'))
      .rejects.toThrow(/dead_lettered_at is missing/);
  });

  it('leaves the other rows untouched', async () => {
    await insertTask(1, TaskStatus.FAILED, 'symbol_not_found: 999');
    await insertTask(2, TaskStatus.PENDING, null);

    await markDeadLettered(adapter, 1, 'symbol_not_found', 'symbol_not_found: 999');

    const other = await readTask(2);
    expect(other.status).toBe(TaskStatus.PENDING);
    expect(other.dead_lettered_at).toBeNull();
  });
});
