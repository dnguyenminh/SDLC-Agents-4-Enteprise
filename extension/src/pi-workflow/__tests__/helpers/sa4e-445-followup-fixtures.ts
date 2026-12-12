import { makeHarness, metaFor, TAB_A, TAB_B, TEST_WORKSPACE_ROOT, type PeerHarness } from '../../../__tests__/peer/helpers.js';
import { beforeEach, afterEach } from 'vitest';
import { settleRunningWorkers } from '../../peer/delegation-settle.js';
import { getAgentRuns, resetAgentRuns, type AgentRun } from '../../peer/agent-runs.js';
import { setWorkerFindingsKb } from '../../peer/worker-findings-kb-port.js';
import type { ParallelWorkerResult, SendResult } from '../../peer/types.js';
import { vi } from 'vitest';

/** Fake KB — mem_ingest returns a sequential id like the backend. */
export const makeKb = () => {
  let next = 900;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

/** A worker result whose blocking wait expired. */
export function runningResult(over: Partial<ParallelWorkerResult> = {}): ParallelWorkerResult {
  return {
    workerId: TAB_B, role: 'qa-agent', title: 'qa-agent → e2e/src', status: 'running',
    taskId: 't-late', output: '', evidenceIds: [], scope: 'e2e/src', attempt: 1, ...over,
  };
}

/** Open an agent run (the state the settle step must close). */
export function openRun(runId: string, patch: Partial<AgentRun> = {}): void {
  getAgentRuns().open({
    runId, tabId: TAB_B, parentTabId: TAB_A, role: 'qa-agent', scope: 'e2e/src',
    title: 'qa-agent → e2e/src', round: 1, attempt: 1, state: 'running',
    startedAt: new Date().toISOString(), filesCovered: [], ...patch,
  });
}

/** Register both tabs and create the task of the still-running worker. */
export function armedHarness(taskId = 't-late'): PeerHarness {
  const h = makeHarness();
  h.registry.register(TAB_A, metaFor(TAB_A));
  h.registry.register(TAB_B, metaFor(TAB_B));
  h.tasks.create({
    taskId, fromTabId: TAB_A, toTabId: TAB_B, message: 'review',
    mode: 'blocking', state: 'queued', createdAt: new Date().toISOString(),
  });
  return h;
}

/** Shared setup/teardown for every suite in this split. */
export function useFollowupFixtures(): void {
  beforeEach(() => {
    resetAgentRuns();
    setWorkerFindingsKb(makeKb());
  });
  afterEach(() => setWorkerFindingsKb(undefined));
}

/**
 * Runs settleRunningWorkers in parallel while tracking max concurrent
 * awaitTerminal calls. Extracted from the 27-line inline callback (U1).
 * Returns { results, maxActive }.
 */
export async function settleParallel(
  results: ParallelWorkerResult[],
  h: PeerHarness,
): Promise<{ results: Awaited<ReturnType<typeof settleRunningWorkers>>; maxActive: number }> {
  let active = 0;
  let maxActive = 0;
  const original = h.tasks.awaitTerminal.bind(h.tasks);
  vi.spyOn(h.tasks, 'awaitTerminal').mockImplementation(async (id: string, ms: number): Promise<SendResult> => {
    active++;
    maxActive = Math.max(maxActive, active);
    try { return await original(id, ms); } finally { active--; }
  });

  const out = await settleRunningWorkers(results, {
    bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT, round: 1, startedAt: Date.now(),
  });
  return { results: out, maxActive };
}
