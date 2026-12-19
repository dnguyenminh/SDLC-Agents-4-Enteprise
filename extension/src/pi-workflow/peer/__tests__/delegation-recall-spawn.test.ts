/**
 * SA4E-454 — spawnRound RECALL routing.
 *
 * A recall spec (recallTabId) must MESSAGE the dead worker's still-alive tab
 * (bus.send) instead of spawning a fresh one — the token-saving path. Fresh
 * specs keep going through executeSpawnParallel exactly as before.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { spawnRound } from '../delegation-spawn.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { executeSpawnParallel } from '../tab-tools.js';
import type { PeerBus } from '../bus.js';
import type { WorkerSpec } from '../delegation-types.js';

vi.mock('../tab-tools.js', () => ({
  executeSpawnParallel: vi.fn(async () => ({ details: { results: [] } })),
}));

const mockSpawn = vi.mocked(executeSpawnParallel);

/** A bus whose send() records the call and returns a completed result. */
function fakeBus(): { bus: PeerBus; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn(async () => ({ taskId: 't-recall', state: 'completed', reply: 'verified report' }));
  return { bus: { send } as unknown as PeerBus, send };
}

function recallSpec(scope = 'e2e/src'): WorkerSpec {
  return { role: 'qa-agent', title: `qa-agent → ${scope}`, task: `review "${scope}"`, scope, attempt: 2, recallTabId: 'tab-w' };
}

function freshSpec(scope = 'backend/src'): WorkerSpec {
  return { role: 'qa-agent', title: `qa-agent → ${scope}`, task: `review "${scope}"`, scope, attempt: 1 };
}

/** Open + kill a run for tab 'tab-w' so the registry sees it as dead-but-alive. */
function deadRunFor(scope: string): void {
  const reg = getAgentRuns();
  reg.open({
    runId: 'r1', tabId: 'tab-w', parentTabId: 'tab-parent', role: 'qa-agent', scope,
    title: `qa-agent → ${scope}`, round: 1, attempt: 1, state: 'running',
    startedAt: new Date().toISOString(), filesCovered: [],
  });
  reg.markDead('r1', 'rejected', 'provider transient error');
}

describe('SA4E-454 — spawnRound recall routing', () => {
  beforeEach(() => {
    resetAgentRuns();
    mockSpawn.mockClear();
    mockSpawn.mockImplementation(async () => ({ details: { results: [] } }) as never);
  });

  it('messages the dead worker tab for a recall spec — NO fresh spawn', async () => {
    deadRunFor('e2e/src');
    const { bus, send } = fakeBus();

    const results = await spawnRound('tab-parent', bus, [recallSpec()], 'blocking', undefined, 2);

    expect(mockSpawn).not.toHaveBeenCalled(); // no new tab
    expect(send).toHaveBeenCalledTimes(1);
    const [from, to, message, mode] = send.mock.calls[0] as [string, string, string, string];
    expect(from).toBe('tab-parent');
    expect(to).toBe('tab-w'); // the dead worker's own tab
    expect(mode).toBe('blocking');
    expect(message).toContain('[RECALL');
    expect(message).toContain('do NOT re-read');
    // The completed recall maps to a fulfilled result on the SAME tab.
    expect(results).toHaveLength(1);
    expect(results[0]!.status).toBe('fulfilled');
    expect(results[0]!.workerId).toBe('tab-w');
  });

  it('re-opens the dead run so a second death still counts', async () => {
    deadRunFor('e2e/src');
    const { bus } = fakeBus();
    await spawnRound('tab-parent', bus, [recallSpec()], 'blocking', undefined, 2);
    const run = getAgentRuns().getByTab('tab-w');
    expect(run?.state).toBe('running'); // re-opened for the recalled turn
  });

  it('still spawns fresh specs through executeSpawnParallel', async () => {
    const { bus, send } = fakeBus();
    await spawnRound('tab-parent', bus, [freshSpec()], 'blocking', undefined, 1);
    expect(mockSpawn).toHaveBeenCalledTimes(1); // fresh spec → spawn path
    expect(send).not.toHaveBeenCalled(); // nothing recalled
  });

  it('handles a MIX: recall messages the tab, fresh spec spawns', async () => {
    deadRunFor('e2e/src');
    mockSpawn.mockImplementation(async () => ({ details: { results: [{ workerId: 'tab-new', role: 'qa-agent', status: 'fulfilled', output: 'x', evidenceIds: [] }] } }) as never);
    const { bus, send } = fakeBus();

    const results = await spawnRound('tab-parent', bus, [recallSpec(), freshSpec()], 'blocking', undefined, 2);

    expect(send).toHaveBeenCalledTimes(1); // only the recall spec is messaged
    expect(mockSpawn).toHaveBeenCalledTimes(1); // only the fresh spec spawns
    expect(results).toHaveLength(2);
  });
});
