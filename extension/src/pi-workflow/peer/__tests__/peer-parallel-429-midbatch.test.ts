/**
 * SA4E-454 review P2 — MID-BATCH 429 stagger: a worker that dies with a 429
 * paces the caller IMMEDIATELY (inside runBlockingWorkers, before the batch
 * settles), so the workers still queued in the SAME peer_spawn_parallel
 * already eat the 2s–5s stagger — not only the caller's NEXT spawn.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import {
  getStaggerDelay, resetPacingState, STAGGER_MIN_MS,
} from '../spawn-concurrency.js';
import { runBlockingWorkers } from '../spawn-parallel-run.js';
import type { ParallelWorkerContext } from '../spawn-parallel-setup.js';
import type { ParallelWorkerResult } from '../types.js';
import type { SpawnWorkerSpec } from '../spawn-types.js';

const workerMock = vi.hoisted(() => vi.fn());
vi.mock('../spawn-parallel-worker.js', () => ({ runParallelWorker: workerMock }));

const okResult = (task: string): ParallelWorkerResult => ({
  workerId: task, role: 'dev-agent', title: task,
  status: 'fulfilled', output: 'ok', evidenceIds: [],
});
const err429 = (task: string): ParallelWorkerResult => ({
  workerId: task, role: 'dev-agent', title: task,
  status: 'rejected', output: '', error: 'HTTP 429 Too Many Requests', evidenceIds: [],
});

/** A minimal worker context around the test harness bus. */
function makeCtx(): ParallelWorkerContext {
  const h = makeHarness();
  h.registry.register(TAB_A, metaFor(TAB_A));
  return { bus: h.bus, callerTabId: TAB_A, workspaceRoot: 'ws', collectLate: true };
}

/** The batch: worker 1 dies with a 429, workers 2+3 are clean. */
const BOOM_BATCH: SpawnWorkerSpec[] = [
  { role: 'dev-agent', task: 'boom' },
  { role: 'dev-agent', task: 'ok-1' },
  { role: 'dev-agent', task: 'ok-2' },
];

/** Arm the worker mock ('boom' ⇒ 429) and record each worker's start time (ms since t0). */
function armWorkerMock(starts: number[], t0: number): void {
  workerMock.mockImplementation(async (_ctx: unknown, w: SpawnWorkerSpec) => {
    starts.push(Date.now() - t0);
    return w.task === 'boom' ? err429(String(w.task)) : okResult(String(w.task));
  });
}

describe('SA4E-454 review P2 — mid-batch 429 stagger', () => {
  afterEach(() => {
    resetPacingState(TAB_A);
    workerMock.mockReset();
    vi.useRealTimers();
  });

  it('a 429 worker paces the caller mid-batch: the queued worker waits out the stagger', async () => {
    vi.useFakeTimers();
    const t0 = Date.now();
    const starts: number[] = [];
    armWorkerMock(starts, t0);
    const run = runBlockingWorkers(makeCtx(), BOOM_BATCH, 2);
    await vi.advanceTimersByTimeAsync(10_000);
    const results = await run;

    expect(results).toHaveLength(3);
    expect(results[0]!.error).toContain('429');
    // concurrency 2 ⇒ workers 1+2 start together; worker 1's 429 is recorded
    // MID-BATCH, so worker 3 must wait out the stagger before it starts.
    expect(starts[1]).toBe(starts[0]);
    expect(starts[2]!).toBeGreaterThanOrEqual(STAGGER_MIN_MS);
    expect(getStaggerDelay(TAB_A)).toBeGreaterThanOrEqual(STAGGER_MIN_MS);
  });

  it('a clean batch leaves no pacing behind (reset after settle)', async () => {
    workerMock.mockImplementation(async (_ctx: unknown, w: SpawnWorkerSpec) => okResult(String(w.task)));
    const results = await runBlockingWorkers(makeCtx(), [{ role: 'dev-agent', task: 'a' }], 2);
    expect(results[0]!.error).toBeUndefined();
    expect(getStaggerDelay(TAB_A)).toBe(0);
  });
});
