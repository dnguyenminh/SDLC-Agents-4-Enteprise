/**
 * VectorDrain — SA4E-467 unit tests (TDD §13.6 / §11).
 *
 * The drain NEVER classifies an error by itself: the decision comes from
 * `decideDeadLetter` and the write from `markDeadLettered` — both owned by
 * SA4E-468 (the shared contract, hotspot H-3).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';

const { markDeadLettered, decideDeadLetter } = vi.hoisted(() => ({
  markDeadLettered: vi.fn(async () => undefined),
  decideDeadLetter: vi.fn((error: string | null | undefined) => ({
    errorClass: 'unknown', action: 'retry_with_backoff' as const, terminal: false, reason: 'r',
  })),
}));

vi.mock('../../task-queue/dead-letter.js', () => ({ markDeadLettered, decideDeadLetter }));

const { VectorDrain, VECTOR_EMBEDDING_TASK_TYPE } = await import('../vector-drain.js');

const logger = pino({ level: 'silent' });

/** A fake adapter that records the statements it receives. */
function fakeAdapter(candidates: Array<Record<string, unknown>> = []) {
  const statements: string[] = [];
  const adapter = {
    getEngine: () => 'postgresql',
    runAsync: vi.fn(async (sql: string) => {
      statements.push(sql);
      return { changes: 1, lastInsertRowid: 1 };
    }),
    getAsync: vi.fn(async () => undefined),
    allAsync: vi.fn(async (sql: string) => {
      statements.push(sql);
      return candidates;
    }),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, statements };
}

/** A pending task row. */
function task(id: number, entryId: number) {
  return {
    id, task_type: VECTOR_EMBEDDING_TASK_TYPE, entry_id: entryId, status: 'PENDING',
    payload: JSON.stringify({ entry_id: entryId, text: 'text' }),
    retry_count: 0, max_retries: 3, priority: 0, created_at: '2026-01-01',
  } as never;
}

const options = { limit: 10, batchSize: 5, concurrency: 1, dryRun: false };

describe('SA4E-467 VectorDrain', () => {
  beforeEach(() => {
    markDeadLettered.mockClear();
    decideDeadLetter.mockClear();
    decideDeadLetter.mockImplementation((error: string | null | undefined) => ({
      errorClass: 'unknown', action: 'retry_with_backoff' as const, terminal: false, reason: 'r',
    }));
  });

  it('selects ONLY the VECTOR_EMBEDDING rows (SA4E-468 owns the others)', async () => {
    const { adapter, statements } = fakeAdapter([task(1, 100)]);
    const drain = new VectorDrain({ db: adapter, logger, processTask: async () => undefined });
    await drain.run(options);
    const select = statements.find((s) => s.includes('SELECT * FROM pending_tasks'));
    expect(select).toContain('task_type = ?');
    expect(select).toContain('status = ?');
  });

  it('reports the candidates without claiming them in dry-run mode', async () => {
    const { adapter, statements } = fakeAdapter([task(1, 100), task(2, 101)]);
    const drain = new VectorDrain({ db: adapter, logger, processTask: async () => undefined });
    const report = await drain.run({ ...options, dryRun: true });
    expect(report.claimed).toBe(2);
    expect(report.skipped).toBe(2);
    expect(report.completed).toBe(0);
    expect(statements.some((s) => s.includes('UPDATE pending_tasks SET status'))).toBe(false);
  });

  it('completes a successful task', async () => {
    const { adapter } = fakeAdapter([task(1, 100)]);
    const drain = new VectorDrain({ db: adapter, logger, processTask: async () => undefined });
    const report = await drain.run(options);
    expect(report.completed).toBe(1);
    expect(report.failed).toBe(0);
    expect(report.deadLettered).toBe(0);
  });

  it('dead-letters a terminal failure EXACTLY once with the 4-parameter signature', async () => {
    decideDeadLetter.mockImplementation(() => ({
      errorClass: 'invalid_payload', action: 'dead_letter' as const, terminal: true, reason: 'bad',
    }));
    const { adapter } = fakeAdapter([task(7, 100)]);
    const drain = new VectorDrain({
      db: adapter, logger,
      processTask: async () => { throw new Error('invalid_payload: broken'); },
    });
    const report = await drain.run(options);
    expect(report.deadLettered).toBe(1);
    expect(markDeadLettered).toHaveBeenCalledTimes(1);
    expect(markDeadLettered).toHaveBeenCalledWith(adapter, 7, 'invalid_payload', 'invalid_payload: broken');
    expect(decideDeadLetter).toHaveBeenCalledWith('invalid_payload: broken');
  });

  it('does NOT dead-letter a transient failure', async () => {
    decideDeadLetter.mockImplementation(() => ({
      errorClass: 'network', action: 'retry_with_backoff' as const, terminal: false, reason: 'transient',
    }));
    const { adapter } = fakeAdapter([task(8, 100)]);
    const drain = new VectorDrain({
      db: adapter, logger,
      processTask: async () => { throw new Error('fetch failed'); },
    });
    const report = await drain.run(options);
    expect(report.failed).toBe(1);
    expect(report.deadLettered).toBe(0);
    expect(markDeadLettered).not.toHaveBeenCalled();
  });

  it('does NOT dead-letter a context_overflow (requeue_after_fix)', async () => {
    decideDeadLetter.mockImplementation(() => ({
      errorClass: 'context_overflow', action: 'requeue_after_fix' as const, terminal: false, reason: 'overflow',
    }));
    const { adapter } = fakeAdapter([task(9, 100)]);
    const drain = new VectorDrain({
      db: adapter, logger,
      processTask: async () => { throw new Error('maximum context length exceeded'); },
    });
    const report = await drain.run(options);
    expect(report.deadLettered).toBe(0);
    expect(report.failed).toBe(1);
    expect(markDeadLettered).not.toHaveBeenCalled();
  });

  it('adds the report counters up', async () => {
    decideDeadLetter.mockImplementation((error: string | null | undefined) => (
      error?.startsWith('invalid_payload')
        ? { errorClass: 'invalid_payload', action: 'dead_letter' as const, terminal: true, reason: 'bad' }
        : { errorClass: 'network', action: 'retry_with_backoff' as const, terminal: false, reason: 'r' }
    ));
    const { adapter } = fakeAdapter([task(1, 100), task(2, 101)]);
    const drain = new VectorDrain({
      db: adapter, logger,
      processTask: async (t) => {
        if (t.id === 1) throw new Error('invalid_payload: x');
        throw new Error('fetch failed');
      },
    });
    const report = await drain.run(options);
    expect(report.claimed).toBe(2);
    expect(report.completed + report.failed + report.deadLettered).toBe(report.claimed);
    expect(report.errors).toHaveLength(2);
  });
});
