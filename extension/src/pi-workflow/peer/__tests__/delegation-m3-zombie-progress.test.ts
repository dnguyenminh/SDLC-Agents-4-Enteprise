/**
 * SA4E-454 m3 — Bug #1 (a worker still 'running' when `runRounds` ends is
 * ABORTED: host abort + task cancel + run kill) + Bug #3 (live progress
 * labels: round start, per-worker-done, and the final tally notice on
 * onProgress before synthesis — the adapter maps its "✅" label to the
 * onPlan status block as well).
 *
 * UAT 2026-12-14 22:04:19: the round-2 worker `1df31a80-r2` kept running 6+
 * minutes after the delegation deadline and burned a 5-minute request into
 * `Request timed out.` — nothing aborted it when the delegation ended.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import {
  makeHarness, metaFor, flushTurn, TAB_A, TEST_WORKSPACE_ROOT, type PeerHarness,
} from '../../../__tests__/peer/helpers.js';
import { runRounds } from '../delegation-blocking.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import type { PeerTabManager } from '../tab-types.js';
import type { AutoDelegateHooks } from '../delegation-plan-emit.js';
import type { AutoDelegateResult } from '../delegation-context.js';

const BUDGET_ENV = 'SDLC_DELEGATION_BUDGET_MS';

/** A fake tab manager that records every created worker tab. */
function makeTabManager(): { tabManager: PeerTabManager; createTab: ReturnType<typeof vi.fn> } {
  let n = 0;
  const createTab = vi.fn(async (opts: { role: string; title?: string }) => ({
    tabId: `w-${++n}`, role: opts.role, title: opts.title,
  }));
  const tabManager = { createTab, closeTab: vi.fn(), notifyTabCreated: vi.fn() } as unknown as PeerTabManager;
  return { tabManager, createTab };
}

/** A prompt turn that NEVER settles — the worker keeps working forever. */
function neverAnswers(): { promptTurn: ReturnType<typeof vi.fn>; release: () => void } {
  const resolvers: Array<(v: { text: string }) => void> = [];
  const promptTurn = vi.fn(() => new Promise<{ text: string }>((resolve) => { resolvers.push(resolve); }));
  return { promptTurn, release: () => { for (const r of resolvers) r({ text: 'done' }); } };
}

/** Capture the hooks the adapter would wire to the chat panel. */
function makeHooks(): { hooks: AutoDelegateHooks; plans: string[]; labels: string[] } {
  const plans: string[] = [];
  const labels: string[] = [];
  return {
    hooks: { onPlan: (t) => { plans.push(t); }, onProgress: (l) => { labels.push(l); } },
    plans,
    labels,
  };
}

/** Run one blocking delegation on the harness (round 1, one scope). */
async function runDelegation(
  h: PeerHarness, tabManager: PeerTabManager, hooks: AutoDelegateHooks,
): Promise<AutoDelegateResult> {
  return runRounds(
    {
      callerTabId: TAB_A, bus: h.bus, tabManager,
      workspaceRoot: TEST_WORKSPACE_ROOT, effectiveScopes: ['src/a'],
    },
    'review the project', ['dev-agent'], [{ role: 'dev-agent', scope: 'src/a' }], 'PLAN', hooks,
  );
}

/** Bug #1 assertions: the zombie was aborted (host + task + run). */
function expectZombieAborted(h: PeerHarness, abortSpy: MockInstance, summary: string): void {
  expect(abortSpy).toHaveBeenCalledWith(TEST_WORKSPACE_ROOT, 'w-1');
  const runs = getAgentRuns().list();
  expect(runs.length).toBeGreaterThan(0);
  expect(runs.every((r) => r.state !== 'running')).toBe(true);
  const zombie = runs.find((r) => r.taskId);
  expect(zombie?.state).toBe('dead');
  expect(h.tasks.get(zombie!.taskId!)?.state).toBe('cancelled');
  expect(summary).toContain('STILL RUNNING');
}

/**
 * Bug #3 assertions: progress labels + the final tally notice. The tally
 * rides onProgress (the adapter maps its "✅ …" label to the onPlan status
 * block too), so onPlan itself stays UNTOUCHED by runRounds (single-call
 * contract of the old auto-delegate-scopes tests).
 */
function expectProgress(plans: string[], labels: string[], tally: string, late: boolean): void {
  expect(plans).toHaveLength(0);
  expect(labels[0]).toContain('Vòng 1 bắt đầu');
  expect(labels.some((l) => /Vòng 1 \(Doer\): 1\/1 xong/.test(l))).toBe(true);
  const notice = labels.find((l) => l.includes('✅ Subagents hoàn tất'));
  expect(notice).toBeDefined();
  expect(notice).toContain(tally);
  if (late) expect(notice).toContain('1 quá hạn đã dừng');
  else expect(notice).not.toContain('quá hạn đã dừng');
  expect(labels[labels.length - 1]).toContain('📝 Đang tổng hợp báo cáo cuối');
}

/** Spy on the session-host registry (the abort seam of Bug #1). */
async function spyAbort(): Promise<MockInstance> {
  const reg = await import('../../session-host/registry.js');
  return vi.spyOn(reg, 'abortSessionHost').mockResolvedValue(true);
}

beforeEach(() => { resetAgentRuns(); });

afterEach(() => {
  delete process.env[BUDGET_ENV];
  resetAgentRuns();
  vi.restoreAllMocks();
});

describe('SA4E-454 m3 Bug #1 + Bug #3 — the end of runRounds', () => {
  it('aborts a still-running worker (host + task + run) and emits the tally', async () => {
    process.env[BUDGET_ENV] = '250';
    const never = neverAnswers();
    const h = makeHarness({ promptTurn: never.promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager } = makeTabManager();
    const abortSpy = await spyAbort();
    const { hooks, plans, labels } = makeHooks();

    const out = await runDelegation(h, tabManager, hooks);

    expectZombieAborted(h, abortSpy, out.summary);
    expectProgress(plans, labels, 'Vòng 1: 0/1', true);
    never.release();
    await flushTurn(6);
  });

  it('does NOT abort workers that finished in time (clean run)', async () => {
    const h = makeHarness(); // promptTurn resolves immediately
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager } = makeTabManager();
    const abortSpy = await spyAbort();
    const { hooks, plans, labels } = makeHooks();

    const out = await runDelegation(h, tabManager, hooks);

    expect(abortSpy).not.toHaveBeenCalled();
    expect(getAgentRuns().list().every((r) => r.state !== 'running')).toBe(true);
    expectProgress(plans, labels, 'Vòng 1: 1/1', false);
    expect(out.summary).not.toContain('STILL RUNNING');
    await flushTurn(6);
  });
});
