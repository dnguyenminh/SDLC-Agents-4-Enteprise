/**
 * SA4E-454 — the UNLIMITED delegation budget (DELEGATION_TOTAL_BUDGET_MS = 0).
 *
 * A valid multi-agent session must let Doers AND Verifiers finish: the old
 * 30-min wall-clock cut aborted 7 healthy verifiers at 30:29 (session
 * `6f78afd9`) while real progress continued. Runaway loops stay bounded by
 * progress guards (MAX_DELEGATION_ROUNDS, death budgets, watchdog, Cancel).
 *
 * These tests pin the three contracts of the change:
 *   1. settleRunningWorker normalizes the infinite remaining budget to
 *      NO_TIMEOUT (0) — never Infinity into awaitTerminal (32-bit overflow).
 *   2. BlockingWaiterRegistry.wait(Infinity) creates NO timer (no PEER_006
 *      1ms overflow) and still resolves on the terminal event.
 *   3. runBudgetedRounds with a startedAt from 2 hours ago + the default
 *      (unlimited) budget runs the whole round WITHOUT a budgetGapRound cut.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { NO_TIMEOUT } from '../constants.js';
import { settleRunningWorker } from '../delegation-settle.js';
import { BlockingWaiterRegistry } from '../task-manager-waiter.js';
import { runBudgetedRounds } from '../delegation-budgeted-rounds.js';
import { runRounds } from '../delegation-blocking.js';
import { resetAgentRuns } from '../agent-runs.js';
import { makeHarness, metaFor, flushTurn, TAB_A, TEST_WORKSPACE_ROOT } from '../../../__tests__/peer/helpers.js';
import type { PeerTask, SendResult } from '../types.js';
import type { PeerTabManager } from '../tab-types.js';

const ENV = 'SDLC_DELEGATION_BUDGET_MS';

afterEach(() => {
  delete process.env[ENV];
  resetAgentRuns();
});

/** Minimal in-flight worker result for the settle test. */
function inFlightRes() {
  return {
    taskId: 'task-1', runId: 'run-1', workerId: 'w-1', role: 'qa-agent', title: 'review',
    status: 'running', output: '', error: undefined,
  } as unknown as Parameters<typeof settleRunningWorker>[0];
}

describe('SA4E-454 — settleRunningWorker honours the unlimited budget', () => {
  it('passes NO_TIMEOUT (0), never Infinity, into awaitTerminal', async () => {
    const awaitTerminal = vi.fn(async () => ({ taskId: 'task-1', state: 'running' } as SendResult));
    const ctx = {
      startedAt: Date.now() - 2 * 60 * 60 * 1000, // 2h ago — expired under the old 30-min cut
      bus: { deps: { tasks: { awaitTerminal } } },
      callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT, round: 1,
    } as unknown as Parameters<typeof settleRunningWorker>[1];

    await settleRunningWorker(inFlightRes(), ctx);

    // The FIRST call is the one settleRunningWorker makes (the background
    // collector may fire a second awaitTerminal — not under test here).
    expect(awaitTerminal).toHaveBeenCalled();
    const [taskId, passedMs] = awaitTerminal.mock.calls[0] as [string, number];
    expect(taskId).toBe('task-1');
    expect(Number.isFinite(passedMs)).toBe(true);
    expect(passedMs).toBe(NO_TIMEOUT); // 0 — wait until terminal, no timer
    expect(Number.isInteger(passedMs)).toBe(true); // never a 32-bit overflowed value
  });
});

describe('SA4E-454 — BlockingWaiterRegistry.wait(Infinity) creates no timer', () => {
  it('does not fire PEER_006 after 1ms and resolves on the terminal event', async () => {
    const events = new EventEmitter();
    const tasks = new Map<string, PeerTask>();
    const running: PeerTask = { taskId: 't-inf', state: 'running', toTabId: 'w-1', fromTabId: TAB_A } as unknown as PeerTask;
    tasks.set('t-inf', running);
    const registry = new BlockingWaiterRegistry(events, tasks as unknown as Map<string, PeerTask>);

    const pending = registry.wait('t-inf', running, Number.POSITIVE_INFINITY);
    let settledEarly = false;
    void pending.then(() => { settledEarly = true; });

    // More than one macrotask tick: a 1ms-overflow timer would have fired here.
    await new Promise((r) => setTimeout(r, 30));
    expect(settledEarly).toBe(false);

    const done: PeerTask = { ...running, state: 'completed', reply: 'verifier report' } as unknown as PeerTask;
    events.emit('task:t-inf', done);
    const result = await pending;
    expect(result.state).toBe('completed');
    expect(result.reply).toBe('verifier report');
  });
});

describe('SA4E-454 — runBudgetedRounds keeps verifiers alive past 2 hours', () => {
  beforeEach(() => {
    resetAgentRuns();
  });

  it('with a 2h-old startedAt the budget can never cut — runRounds runs the FULL round', async () => {
    // budgetExpired(2h ago) === false is asserted in delegation-budget.test.ts
    // (unlimited default); here the SAME unlimited budget drives a REAL round:
    // workers spawn, run and settle — no budgetGapRound anywhere.
    const h = makeHarness(); // default promptTurn resolves with 'mock reply' → completed
    h.registry.register(TAB_A, metaFor(TAB_A));
    let n = 0;
    const createTab = vi.fn(async () => ({ tabId: `w-${++n}`, role: 'qa-agent' }));
    const tabManager = { createTab, closeTab: vi.fn(), notifyTabCreated: vi.fn() } as unknown as PeerTabManager;

    const out = await runRounds(
      { callerTabId: TAB_A, bus: h.bus, tabManager, workspaceRoot: TEST_WORKSPACE_ROOT, effectiveScopes: ['src/a'] },
      'review the project', ['dev-agent'], [{ role: 'dev-agent', scope: 'src/a' }], 'PLAN',
    );

    expect(createTab).toHaveBeenCalled(); // the worker REALLY ran
    // The ONLY budget-cut marker is budgetGapRound's exact message — a plain
    // 'GAP'/'WORK BUDGET' in the summary is legitimate worker content.
    expect(out.summary).not.toMatch(/delegation budget exhausted/i);
    await flushTurn(4);
  });

  it('runBudgetedRounds itself produces NO budgetGapRound with a 2h-old startedAt', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tabManager = { createTab: vi.fn(), closeTab: vi.fn(), notifyTabCreated: vi.fn() } as unknown as PeerTabManager;
    const ctx = {
      callerTabId: TAB_A, bus: h.bus, tabManager,
      workspaceRoot: TEST_WORKSPACE_ROOT, effectiveScopes: ['src/a'],
    };

    const rounds = await runBudgetedRounds(ctx, [{ role: 'qa-agent', scope: 'src/a' }], Date.now() - 2 * 60 * 60 * 1000, undefined);

    // A budgetGapRound carries the "delegation budget exhausted" error — with
    // budget 0 it can NEVER appear, no matter how old startedAt is.
    const gap = rounds.filter((r) => /budget/i.test(JSON.stringify(r.results)));
    expect(gap).toHaveLength(0);
    expect(rounds.length).toBeGreaterThanOrEqual(1);
    await flushTurn(4);
  });
});
