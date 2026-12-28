/**
 * SA4E-479 FEAT-002 — jobs on SQLite: lock concurrency (second start -> JOB_RUNNING), state machine,
 * cancel at a batch boundary, interrupted recovery + audit, log buffer and redactor.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import type { MigrationExecutor } from '../../models/ExecutorContract.js';
import type { JobResultAuditor, JobStartRequest } from '../../models/JobRunnerTypes.js';
import { getDescriptor } from '../../registry/MigrationRegistry.js';
import { ensureConsoleSchema } from '../../schema/ConsoleSchemaBootstrap.js';
import { sqliteCtx } from '../../executors/__tests__/exec-fixtures.js';
import { JobLock } from '../JobLock.js';
import { JobLogBuffer, LOG_CAPACITY } from '../JobLogBuffer.js';
import { recoverInterruptedJobs } from '../JobRecovery.js';
import { JobRunner } from '../JobRunner.js';
import { JobStore } from '../JobStore.js';
import { redactSecrets } from '../redactor.js';

/** An executor whose apply loops batches until cancelled (or `batches` are done). */
function batchExecutor(batches: number, gate: Promise<void>): MigrationExecutor & { seen: number } {
  const exec = {
    seen: 0,
    apply: async (ctx: any, sink: any) => {
      await gate;
      while (exec.seen < batches && !ctx.signal.aborted) {
        exec.seen += 1;
        sink.log(`batch ${exec.seen} postgres://admin:s3cret@db/x`);
        await new Promise((r) => setTimeout(r, 5));
      }
      return { changes: exec.seen, cancelled: ctx.signal.aborted, report: {} };
    },
  };
  return exec as unknown as MigrationExecutor & { seen: number };
}

describe('JobRunner / JobLock / JobRecovery (SQLite)', () => {
  let db: SqliteAdapter;
  let store: JobStore;
  let audits: string[];
  const auditor: JobResultAuditor = { recordResult: async (_a, p) => { audits.push(`${p.jobId}:${p.result}`); } };
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await ensureConsoleSchema(db as unknown as DatabaseAdapter);
    store = new JobStore(db as unknown as DatabaseAdapter);
    audits = [];
  });
  afterEach(async () => { await db.disconnect(); });

  /** A start request for the backlog drain (cancellable). */
  const request = (jobId: string, executor: MigrationExecutor): JobStartRequest => ({
    jobId, descriptor: getDescriptor('b468-backlog-drain'), kind: 'apply', executor, planHash: 'a'.repeat(64), backupId: null,
    actor: { userId: 'u1', username: 'admin', ip: '127.0.0.1' },
    open: async (signal) => ({ ctx: sqliteCtx(db as unknown as DatabaseAdapter, signal), close: async () => undefined }),
  });

  it('a second start while a job runs is refused with JOB_RUNNING; the lock frees afterwards', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const runner = new JobRunner(store, new JobLock(), auditor);
    await runner.start(request('job-1', batchExecutor(2, gate)));
    await expect(runner.start(request('job-2', batchExecutor(1, Promise.resolve())))).rejects.toMatchObject({ code: 'JOB_RUNNING' });
    release();
    await runner.idle();
    expect((await store.get('job-1'))?.state).toBe('succeeded');
    expect(await store.get('job-2')).toBeNull();
    await runner.start(request('job-3', batchExecutor(1, Promise.resolve())));
    await runner.idle();
    expect(audits).toEqual(['job-1:succeeded', 'job-3:succeeded']);
  });

  it('cancel stops at a batch boundary and records cancelled; the log tail is redacted', async () => {
    const runner = new JobRunner(store, new JobLock(), auditor);
    const exec = batchExecutor(1000, Promise.resolve());
    await runner.start(request('job-c', exec));
    await new Promise((r) => setTimeout(r, 30));
    runner.cancel('job-c');
    await runner.idle();
    const job = await store.get('job-c');
    expect(job?.state).toBe('cancelled');
    expect(exec.seen).toBeLessThan(1000);
    expect(job?.logTail).toContain('postgres://***:***@db/x');
    expect(job?.logTail).not.toContain('s3cret');
  });

  it('a failing executor ends failed with the error code and releases the lock', async () => {
    const lock = new JobLock();
    const runner = new JobRunner(store, lock, auditor);
    const failing = { apply: async () => { throw Object.assign(new Error('boom'), { code: 'KB_X_FAILED' }); } } as unknown as MigrationExecutor;
    await runner.start(request('job-f', failing));
    await runner.idle();
    expect(await store.get('job-f')).toMatchObject({ state: 'failed', errorCode: 'KB_X_FAILED' });
    expect(lock.isHeld()).toBe(false);
  });

  it('a non-cancellable job refuses cancel with NOT_CANCELLABLE', async () => {
    const runner = new JobRunner(store, new JobLock(), auditor);
    const req = { ...request('job-n', batchExecutor(3, Promise.resolve())), descriptor: getDescriptor('m022-generation-tables') };
    await runner.start(req);
    expect(() => runner.cancel('job-n')).toThrow(expect.objectContaining({ code: 'NOT_CANCELLABLE' }));
    await runner.idle();
  });

  it('startup recovery marks running/queued jobs interrupted and audits each', async () => {
    const base = { migrationId: 'm009-backlog-schema' as const, kind: 'apply' as const, planHash: null, databaseName: 'sqlite', userId: 'u1',
      backupId: null, progressDone: null, progressTotal: null, logTail: '', errorCode: null, startedAt: '2026-01-01T00:00:00Z', endedAt: null };
    await store.insert({ ...base, jobId: 'r1', state: 'running' });
    await store.insert({ ...base, jobId: 'q1', state: 'queued' });
    await store.insert({ ...base, jobId: 's1', state: 'succeeded' });
    const recovered = await recoverInterruptedJobs(db as unknown as DatabaseAdapter, auditor);
    expect(recovered.sort()).toEqual(['q1', 'r1']);
    expect((await store.get('r1'))?.state).toBe('interrupted');
    expect((await store.get('s1'))?.state).toBe('succeeded');
    expect(audits.sort()).toEqual(['q1:interrupted', 'r1:interrupted']);
  });
});

describe('JobLock advisory leg', () => {
  it('another instance holding the advisory lock -> JOB_RUNNING and the mutex is freed', async () => {
    const lock = new JobLock();
    const client = { query: async () => ({ rows: [{ locked: false }], rowCount: 1 }) };
    await expect(lock.acquire('j', client)).rejects.toMatchObject({ code: 'JOB_RUNNING' });
    expect(lock.isHeld()).toBe(false);
  });
});

describe('JobLogBuffer + redactor', () => {
  it('keeps the last 500 lines and flushes after 50 lines', () => {
    const buf = new JobLogBuffer(() => 0);
    // First line always flushes immediately (flushedOnce=false); clear it before checking the 50-line batch threshold.
    buf.append('init');
    expect(buf.shouldFlush()).toBe(true);
    buf.takeTail();
    for (let i = 0; i < 49; i++) buf.append(`l${i}`);
    expect(buf.shouldFlush()).toBe(false);
    buf.append('l49');
    expect(buf.shouldFlush()).toBe(true);
    for (let i = 0; i < 600; i++) buf.append(`m${i}`);
    expect(buf.size).toBe(LOG_CAPACITY);
    expect(buf.takeTail().split('\n')[0]).toBe('m100');
  });
  it('redacts connection strings, password pairs, JSON passwords and PGPASSWORD', () => {
    const out = redactSecrets('postgresql://u:p@h:5432/d host=h password=hunter2 {"password":"x1"} PGPASSWORD=abc');
    expect(out).toBe('postgresql://***:***@h:5432/d host=h password=*** {"password":"***"} PGPASSWORD=***');
  });
});
