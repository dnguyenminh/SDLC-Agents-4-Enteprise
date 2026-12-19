/**
 * SA4E-445 fix #7 — the settle step: a worker that outlived the blocking wait
 * is AWAITED inside the delegation budget instead of being re-spawned.
 *
 * UAT 2026-11-27: the live worker looked "failed" → the scope was reviewed
 * three times in parallel. Here the live worker is awaited, its report is
 * stored, and the round advances with a VERIFIER instead of a retry.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B, TEST_WORKSPACE_ROOT } from '../../../__tests__/peer/helpers.js';
import { settleRunningWorker, settleRunningWorkers } from '../delegation-settle.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { readWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import type { ParallelWorkerResult } from '../types.js';

/** Fake KB — mem_ingest returns a sequential id like the backend. */
const makeKb = () => {
  let next = 900;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

/** A worker result whose blocking wait expired. */
function runningResult(over: Partial<ParallelWorkerResult> = {}): ParallelWorkerResult {
  return {
    workerId: TAB_B,
    role: 'qa-agent',
    title: 'qa-agent → e2e/src',
    status: 'running',
    taskId: 't-late',
    output: '',
    evidenceIds: [],
    scope: 'e2e/src',
    attempt: 1,
    ...over,
  };
}

afterEach(() => setWorkerFindingsKb(undefined));

describe('fix #7 — settle a worker that outlived the blocking wait', () => {
  beforeEach(() => setWorkerFindingsKb(makeKb()));

  it('turns the late worker into a FULFILLED result (no re-spawn needed)', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const task = h.tasks.create({
      taskId: 't-late', fromTabId: TAB_A, toTabId: TAB_B, message: 'review',
      mode: 'blocking', state: 'queued', createdAt: new Date().toISOString(),
    });
    setTimeout(() => h.tasks.setCompleted(task.taskId, '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1'), 20);

    const out = await settleRunningWorker(runningResult(), {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: '', round: 1, startedAt: Date.now(),
    });
    expect(out.status).toBe('fulfilled');
    expect(out.output).toContain('cast.test.ts');
  });

  it('stores the late findings so the coordinator can recall them', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const task = h.tasks.create({
      taskId: 't-late', fromTabId: TAB_A, toTabId: TAB_B, message: 'review',
      mode: 'blocking', state: 'queued', createdAt: new Date().toISOString(),
    });
    setTimeout(() => h.tasks.setCompleted(task.taskId, '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1'), 20);

    await settleRunningWorker(runningResult(), {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT, round: 1, startedAt: Date.now(),
    });
    const index = readWorkerFindingsIndex(TAB_A, TEST_WORKSPACE_ROOT);
    expect(index.length).toBeGreaterThan(0);
  });

  it('keeps the worker RUNNING when the delegation budget is spent', async () => {
    // SA4E-454: the DEFAULT budget is unlimited (0) — an explicit finite
    // ceiling via the env override is what makes "the budget expired" a testable
    // state again (the unlimited default simply waits for the worker).
    process.env.SDLC_DELEGATION_BUDGET_MS = '60000';
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    h.tasks.create({
      taskId: 't-late', fromTabId: TAB_A, toTabId: TAB_B, message: 'review',
      mode: 'blocking', state: 'queued', createdAt: new Date().toISOString(),
    });

    const out = await settleRunningWorker(runningResult(), {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: '', round: 1,
      startedAt: Date.now() - 60 * 60 * 1000, // the 1-min ceiling expired an hour ago
    });
    expect(out.status).toBe('running');
    delete process.env.SDLC_DELEGATION_BUDGET_MS;
  });

  it('leaves the already-terminal results untouched', async () => {
    const h = makeHarness();
    const done: ParallelWorkerResult = {
      workerId: TAB_B, role: 'qa-agent', title: 'x', status: 'fulfilled', output: 'ok', evidenceIds: [],
    };
    const out = await settleRunningWorkers([done], {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: '', round: 1, startedAt: Date.now(),
    });
    expect(out).toEqual([done]);
  });
});
