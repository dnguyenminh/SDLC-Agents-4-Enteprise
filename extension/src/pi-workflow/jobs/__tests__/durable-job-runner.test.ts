/**
 * SA4E-445 — DurableJobRunner/Store unit tests: full-batch counters, cooperative
 * pause/cancel with the EXACT on-disk cursor + duplication-free resume, per-item
 * error recording, atomic persistence across store re-instantiation, and the
 * list/get/remove round-trips. Real temp workspace — no mocks on the disk layer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import { WORKSPACE_DIRS } from '../../../config/harness-constants.js';
import { DurableJobStore } from '../durable-job-store.js';
import { DurableJobRunner } from '../durable-job-runner.js';
import { newDurableJobRecord } from '../models/durable-job.js';

let root: string;
let store: DurableJobStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'durable-job-'));
  store = new DurableJobStore(root);
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** 'skip' → skipped, 'bad' → throws 'boom', anything else succeeds. */
const handler = async (item: string): Promise<string | void> => {
  if (item === 'skip') return 'skipped';
  if (item === 'bad') throw new Error('boom');
};

describe('DurableJobRunner — full batch', () => {
  it('runs every item to completion with exact counters', async () => {
    const runner = new DurableJobRunner(store);
    const record = await runner.start({ id: 'job-full', kind: 'kb-index', items: ['a', 'b', 'skip', 'c'] }, handler);
    expect(record.status).toBe('completed');
    expect(record.cursor).toBe(4);
    expect(record.succeeded).toBe(3);
    expect(record.skipped).toBe(1);
    expect(record.failed).toBe(0);
    expect(record.errors).toEqual([]);
  });

  it('records a per-item failure (index + item + reason) and keeps running', async () => {
    const runner = new DurableJobRunner(store);
    const record = await runner.start({ id: 'job-fail', kind: 'kb-index', items: ['a', 'bad', 'b'] }, handler);
    expect(record.status).toBe('completed');
    expect(record.failed).toBe(1);
    expect(record.succeeded).toBe(2);
    expect(record.errors).toEqual([{ index: 1, item: 'bad', reason: 'boom' }]);
    expect(record.cursor).toBe(3); // the failed item is consumed — resume never re-runs it
  });

  it('auto-pauses when maxConsecutiveFailures is reached and resets on success', async () => {
    const runner = new DurableJobRunner(store, { maxConsecutiveFailures: 3 });
    const record = await runner.start(
      { id: 'job-cb', kind: 'kb-index', items: ['bad', 'bad', 'a', 'bad', 'bad', 'bad', 'a', 'a'] },
      handler,
    );
    expect(record.status).toBe('paused');
    expect(record.cursor).toBe(6); // paused right after 3 consecutive failures (indices 3, 4, 5)
    expect(record.succeeded).toBe(1);
    expect(record.failed).toBe(5);
  });
});

describe('DurableJobRunner — pause/cancel + resume', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => `i${i}`);

  it('pauses mid-batch: exact cursor on disk, resume finishes without duplicates', async () => {
    const runner = new DurableJobRunner(store, { batchSize: 4 });
    const processed: number[] = [];
    const tracking = async (_item: string, index: number): Promise<void> => {
      processed.push(index);
      if (index === 5) runner.pause('job-pause'); // abort mid-2nd-batch
    };
    const paused = await runner.start({ id: 'job-pause', kind: 'kb-index', items: twelve }, tracking);
    expect(paused.status).toBe('paused');
    expect(paused.cursor).toBe(6); // items 0..5 done
    const onDisk = await store.get<string>('job-pause');
    expect(onDisk?.status).toBe('paused');
    expect(onDisk?.cursor).toBe(6); // the EXACT cursor is persisted
    const done = await runner.resume<string>('job-pause', tracking);
    expect(done.status).toBe('completed');
    expect(done.cursor).toBe(12);
    expect(done.succeeded).toBe(12);
    expect(processed).toEqual([...Array(12).keys()]); // each item exactly once — no duplicates
  });

  it('cancels mid-batch: exact cursor on disk with status cancelled', async () => {
    const runner = new DurableJobRunner(store, { batchSize: 4 });
    const cancelled = await runner.start(
      { id: 'job-cancel', kind: 'kb-index', items: twelve },
      async (_item: string, index: number) => { if (index === 6) runner.cancel('job-cancel'); },
    );
    expect(cancelled.status).toBe('cancelled');
    const onDisk = await store.get<string>('job-cancel');
    expect(onDisk?.status).toBe('cancelled');
    expect(onDisk?.cursor).toBe(7); // items 0..6 done — exact
  });

  it('resuming a completed job is rejected; an unknown job is rejected', async () => {
    const runner = new DurableJobRunner(store);
    await runner.start({ id: 'job-done', kind: 'kb-index', items: ['a'] }, handler);
    await expect(runner.resume('job-done', handler)).rejects.toThrow(/already completed/);
    await expect(runner.resume('job-ghost', handler)).rejects.toThrow(/not found/);
  });
});

describe('DurableJobStore — atomic persistence + round-trips', () => {
  it('survives re-instantiating the store from disk (checkpoint round-trip)', async () => {
    const rec = newDurableJobRecord({ kind: 'kb-index', items: ['a', 'b'] }, 'job-rt');
    await store.create(rec);
    rec.status = 'running';
    rec.cursor = 1;
    rec.succeeded = 1;
    rec.updatedAt = '2026-12-26T00:00:00.000Z';
    await store.save(rec);
    const fresh = new DurableJobStore(root); // re-instantiated — reads only from disk
    expect(await fresh.get<string>('job-rt')).toEqual(rec);
    expect((await fresh.list<string>()).map((r) => r.id)).toContain('job-rt');
  });

  it('writes atomically (temp + rename — no .tmp leftovers)', async () => {
    const rec = newDurableJobRecord({ kind: 'kb-index', items: ['a'] }, 'job-atom');
    await store.create(rec);
    await store.save({ ...rec, cursor: 1 });
    const files = fs.readdirSync(path.join(root, WORKSPACE_DIRS.jobs));
    expect(files).toEqual(['job-atom.json']); // exactly one file — no temp debris
  });

  it('list / get / remove round-trip cleanly', async () => {
    await store.create(newDurableJobRecord({ kind: 'k1', items: ['a'] }, 'job-x'));
    await store.create(newDurableJobRecord({ kind: 'k2', items: ['b'] }, 'job-y'));
    const list = await store.list();
    expect(list.map((r) => r.id).sort()).toEqual(['job-x', 'job-y']);
    expect(await store.get('job-x')).toMatchObject({ kind: 'k1', status: 'queued' });
    expect(await store.get('job-missing')).toBeNull();
    expect(await store.remove('job-x')).toBe(true);
    expect(await store.get('job-x')).toBeNull();
    expect(await store.remove('job-x')).toBe(false); // second remove — already gone
  });

  it('rejects duplicate ids and path-traversal ids (fail loudly)', async () => {
    const rec = newDurableJobRecord({ kind: 'k', items: [] }, 'dup');
    await store.create(rec);
    await expect(store.create(rec)).rejects.toThrow(/already exists/);
    await expect(store.create(newDurableJobRecord({ kind: 'k', items: [] }, '../evil'))).rejects.toThrow(/invalid durable job id/);
  });
});
