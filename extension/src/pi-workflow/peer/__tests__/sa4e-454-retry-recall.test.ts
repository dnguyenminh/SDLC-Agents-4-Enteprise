/**
 * SA4E-454 — a `fulfilled` worker's RETRY reuses its OWN tab (recallTabId); it is
 * NOT only the `(recreate)` path that recalls. Live `4da173fa`: the `(retry)`
 * round opened a NEW tab and lost every file the worker had already read. The
 * Verifier is NEVER recalled (Doer ≠ Checker — a Checker stays fresh-context).
 * Split from delegation-round-policy.test.ts (already at the 200-line budget).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { nextRoundSpecs } from '../delegation-rounds.js';
import { withRecallIfAlive } from '../delegation-recall.js';
import { AgentRunRegistry, getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import type { WorkerSpec } from '../delegation-types.js';
import type { ParallelWorkerResult } from '../types.js';

function spec(scope = 'e2e/src'): WorkerSpec {
  return { role: 'qa-agent', title: `qa-agent → ${scope}`, task: `review "${scope}"`, scope, attempt: 1 };
}
function fulfilled(tabId: string, output: string): ParallelWorkerResult {
  return { workerId: tabId, tabId, role: 'qa-agent', title: 'qa-agent → e2e/src', status: 'fulfilled', output, evidenceIds: [] };
}
function openRun(reg: AgentRunRegistry, runId: string, tabId: string): void {
  reg.open({
    runId, tabId, parentTabId: 'p', role: 'qa-agent', scope: 'e2e/src', title: 'qa',
    round: 1, attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
  });
}
const retryOf = (over: Partial<WorkerSpec> = {}): WorkerSpec =>
  ({ role: 'qa-agent', title: 'qa-agent → e2e/src (retry)', task: 'review', scope: 'e2e/src', ...over });

describe('withRecallIfAlive — the retry-recall decision (direct)', () => {
  it('attaches recallTabId for a FINISHED run whose tab is still alive', () => {
    const reg = new AgentRunRegistry();
    openRun(reg, 'r1', 'tab-d1');
    reg.markFinished('r1');
    const out = withRecallIfAlive(retryOf(), fulfilled('tab-d1', 'x'), { registry: reg, isTabAlive: () => true });
    expect(out.recallTabId).toBe('tab-d1');
  });

  it('attaches recallTabId for a DEAD run too (the recreate path shares it)', () => {
    const reg = new AgentRunRegistry();
    openRun(reg, 'r1', 'tab-d1');
    reg.markDead('r1', 'rejected', 'boom');
    const out = withRecallIfAlive(retryOf(), fulfilled('tab-d1', 'x'), { registry: reg, isTabAlive: () => true });
    expect(out.recallTabId).toBe('tab-d1');
  });

  it('does NOT recall a CLOSED tab (isTabAlive false) nor a tab with no run', () => {
    const reg = new AgentRunRegistry();
    openRun(reg, 'r1', 'tab-d1');
    reg.markFinished('r1');
    const closed = withRecallIfAlive(retryOf(), fulfilled('tab-d1', 'x'), { registry: reg, isTabAlive: () => false });
    expect(closed.recallTabId).toBeUndefined();
    const noRun = withRecallIfAlive(retryOf(), fulfilled('tab-none', 'x'), { registry: reg, isTabAlive: () => true });
    expect(noRun.recallTabId).toBeUndefined();
  });
});

describe('nextRoundSpecs — a fulfilled RETRY reuses its tab; a Verifier never does', () => {
  beforeEach(() => { resetAgentRuns(); });

  it('an UNSTRUCTURED reply → (retry) WITH recallTabId when the tab is alive', () => {
    const reg = getAgentRuns();
    openRun(reg, 'r1', 'tab-d1');
    reg.markFinished('r1');
    const res = fulfilled('tab-d1', '[UNSTRUCTURED THINKING FALLBACK] reviewed the scope but cited no file:line.\nFINDINGS: 2');
    const out = nextRoundSpecs({ round: 1, specs: [spec()], results: [res] }, { isTabAlive: () => true });
    expect(out).toHaveLength(1);
    expect(out[0].title).toContain('(retry)');
    expect(out[0].recallTabId).toBe('tab-d1');
  });

  it('FINDINGS: 0 with UNREAD files → (retry) WITH recallTabId (clean-zero branch)', () => {
    const reg = getAgentRuns();
    openRun(reg, 'r1', 'tab-d2');
    reg.recordFiles('r1', ['e2e/src/read.ts']);
    reg.markFinished('r1');
    const res = fulfilled('tab-d2', 'nothing to report\nFINDINGS: 0');
    const ctx = { isTabAlive: () => true, realFilesInScope: new Map([['e2e/src', ['e2e/src/read.ts', 'e2e/src/unread.ts']]]) };
    const out = nextRoundSpecs({ round: 1, specs: [spec()], results: [res] }, ctx);
    expect(out[0].title).toContain('(retry)');
    expect(out[0].recallTabId).toBe('tab-d2');
  });

  it('a CLOSED tab → (retry) WITHOUT recallTabId (a fresh clean tab)', () => {
    const reg = getAgentRuns();
    openRun(reg, 'r1', 'tab-d3');
    reg.markFinished('r1');
    const res = fulfilled('tab-d3', 'nothing to report\nFINDINGS: 0');
    const out = nextRoundSpecs({ round: 1, specs: [spec()], results: [res] }, { isTabAlive: () => false });
    expect(out[0].title).toContain('(retry)');
    expect(out[0].recallTabId).toBeUndefined();
  });

  it('a VERIFIER (findings present) NEVER gets recallTabId — Doer ≠ Checker', () => {
    const reg = getAgentRuns();
    openRun(reg, 'r1', 'tab-v1');
    reg.markFinished('r1');
    const res = fulfilled('tab-v1', '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1');
    const out = nextRoundSpecs({ round: 1, specs: [spec()], results: [res] }, { isTabAlive: () => true });
    expect(out).toHaveLength(1);
    expect(out[0].verifier).toBe(true);
    expect(out[0].recallTabId).toBeUndefined();
  });
});