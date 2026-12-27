/**
 * SA4E-454 — spawnRound RECALL routing + the P0 recall fixes.
 *
 * A recall spec (recallTabId) must MESSAGE the dead worker's still-alive tab
 * (bus.send) instead of spawning a fresh one — the token-saving path. The P0
 * fixes under test (live session `01a28efb`): results[i] stays 1-1 with specs[i],
 * a visible errored worker KEEPS its tab, a plain-object PeerError is formatted
 * (never `[object Object]`) and reverts the run to `dead` (no DUPLICATE_SCOPE),
 * and NVIDIA NIM's `DEGRADED function` counts as transient.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { spawnRound } from '../delegation-spawn.js';
import { shouldCloseWorkerTab } from '../spawn-worker-tab-policy.js';
import { isTransientText } from '../peer-transient-policy.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { executeSpawnParallel } from '../tab-tools.js';
import type { PeerBus } from '../bus.js';
import type { WorkerSpec } from '../delegation-types.js';

vi.mock('../tab-tools.js', () => ({
  executeSpawnParallel: vi.fn(async () => ({ details: { results: [] } })),
}));
// SA4E-454 final hardening: control `storeWorkerFindings` to prove a KB-write
// failure AFTER a successful recall does NOT flip the run to dead (fail-open).
const { storeMocks } = vi.hoisted(() => ({ storeMocks: { storeWorkerFindings: vi.fn(async (): Promise<null> => null) } }));
vi.mock('../worker-findings-store.js', () => ({ storeWorkerFindings: (...a: unknown[]) => storeMocks.storeWorkerFindings(...a) }));

const mockSpawn = vi.mocked(executeSpawnParallel);

/** A bus whose send() records the call; deps.registry lets recall verify the tab. */
function fakeBus(reply = 'verified report', throwErr?: unknown, wsRoot = ''): { bus: PeerBus; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn(async () => {
    if (throwErr !== undefined) throw throwErr;
    return { taskId: 't-recall', state: 'completed', reply };
  });
  const bus = { send, deps: { registry: { getEntry: (tabId: string) => ({ tabId, workspaceRoot: wsRoot }) } } } as unknown as PeerBus;
  return { bus, send };
}

function recallSpec(scope: string, tabId: string): WorkerSpec {
  return { role: 'qa-agent', title: `qa → ${scope}`, task: `review "${scope}"`, scope, attempt: 2, recallTabId: tabId };
}
function freshSpec(scope: string): WorkerSpec {
  return { role: 'qa-agent', title: `qa → ${scope}`, task: `review "${scope}"`, scope, attempt: 1 };
}
/** Open + kill a run for a tab so the registry sees it as dead-but-alive. */
function deadRunFor(scope: string, tabId: string, runId: string): void {
  const reg = getAgentRuns();
  reg.open({
    runId, tabId, parentTabId: 'tab-parent', role: 'qa-agent', scope,
    title: `qa → ${scope}`, round: 1, attempt: 1, state: 'running',
    startedAt: new Date().toISOString(), filesCovered: [],
  });
  reg.markDead(runId, 'rejected', 'provider transient error');
}

describe('SA4E-454 — spawnRound recall routing', () => {
  beforeEach(() => {
    resetAgentRuns();
    mockSpawn.mockClear();
    mockSpawn.mockImplementation(async () => ({ details: { results: [] } }) as never);
  });

  it('messages the dead worker tab for a recall spec — NO fresh spawn', async () => {
    deadRunFor('e2e/src', 'tab-w', 'r1');
    const { bus, send } = fakeBus();
    const results = await spawnRound('tab-parent', bus, [recallSpec('e2e/src', 'tab-w')], 'blocking', undefined, 2);
    expect(mockSpawn).not.toHaveBeenCalled(); // no new tab
    expect(send).toHaveBeenCalledTimes(1);
    const [from, to, message, mode] = send.mock.calls[0] as [string, string, string, string];
    expect(from).toBe('tab-parent');
    expect(to).toBe('tab-w'); // the dead worker's own tab
    expect(mode).toBe('blocking');
    expect(message).toContain('[RECALL');
    expect(message).toContain('do NOT re-read');
    expect(results).toHaveLength(1);
    expect(results[0]!.status).toBe('fulfilled');
    expect(results[0]!.workerId).toBe('tab-w');
  });

  it('a SUCCESSFUL recall finishes the run (scope freed, not stuck running)', async () => {
    deadRunFor('e2e/src', 'tab-w', 'r1');
    const { bus } = fakeBus();
    await spawnRound('tab-parent', bus, [recallSpec('e2e/src', 'tab-w')], 'blocking', undefined, 2);
    // P0: the old code left the run 'running' forever → every later round hit
    // DUPLICATE_SCOPE. A finished recall now releases the scope.
    expect(getAgentRuns().getByTab('tab-w')?.state).toBe('finished');
  });

  it('still spawns fresh specs through executeSpawnParallel', async () => {
    const { bus, send } = fakeBus();
    await spawnRound('tab-parent', bus, [freshSpec('backend/src')], 'blocking', undefined, 1);
    expect(mockSpawn).toHaveBeenCalledTimes(1); // fresh spec → spawn path
    expect(send).not.toHaveBeenCalled(); // nothing recalled
  });
});

describe('SA4E-454 P0 — index alignment + error honesty + tab retention', () => {
  beforeEach(() => {
    resetAgentRuns();
    mockSpawn.mockClear();
  });

  it('results[i] lines up 1-1 with specs[i] for a mixed recall/verifier round', async () => {
    deadRunFor('e2e/src', 'tab-r0', 'r0');
    deadRunFor('api/src', 'tab-r2', 'r2');
    mockSpawn.mockImplementation(async () => ({ details: { results: [
      { workerId: 'tab-v1', role: 'qa-agent', status: 'fulfilled', output: 'v1', evidenceIds: [] },
      { workerId: 'tab-v3', role: 'qa-agent', status: 'fulfilled', output: 'v3', evidenceIds: [] },
    ] } }) as never);
    const { bus } = fakeBus();
    const specs = [recallSpec('e2e/src', 'tab-r0'), freshSpec('ver-1'), recallSpec('api/src', 'tab-r2'), freshSpec('ver-3')];
    const results = await spawnRound('tab-parent', bus, specs, 'blocking', undefined, 2);
    expect(results).toHaveLength(4);
    expect(results.map((r) => r.workerId)).toEqual(['tab-r0', 'tab-v1', 'tab-r2', 'tab-v3']);
  });

  it('a FAILED recall with a plain-object PeerError reports the message + reverts to dead', async () => {
    deadRunFor('e2e/src', 'tab-w', 'r1');
    const { bus } = fakeBus(undefined, { code: 'PEER_001', message: 'not found' });
    const results = await spawnRound('tab-parent', bus, [recallSpec('e2e/src', 'tab-w')], 'blocking', undefined, 2);
    expect(results[0]!.error).toContain('not found');
    expect(results[0]!.error).not.toContain('[object Object]');
    expect(getAgentRuns().getByTab('tab-w')?.state).toBe('dead'); // not stuck 'running'
  });

  it('a visible worker is NEVER auto-closed (headless only) — its tab stays recallable', () => {
    expect(shouldCloseWorkerTab(false, false)).toBe(false); // visible, errored → KEEP
    expect(shouldCloseWorkerTab(false, true)).toBe(true); // headless → close
    expect(shouldCloseWorkerTab(true, false)).toBe(false); // wait expired → late collector
  });
});

describe('SA4E-454 P0 — NVIDIA NIM DEGRADED function is transient', () => {
  it('isTransientText accepts the 400 DEGRADED-function tool-router state', () => {
    expect(isTransientText('400 {"detail":"Function id ntr: DEGRADED function cannot be invoked"}')).toBe(true);
  });
});

describe('SA4E-454 final hardening — recall safety', () => {
  beforeEach(() => { resetAgentRuns(); mockSpawn.mockClear(); });

  it('a KB-write failure AFTER a successful recall does NOT flip the run to dead', async () => {
    deadRunFor('e2e/src', 'tab-w', 'r1');
    storeMocks.storeWorkerFindings.mockRejectedValueOnce(new Error('KB write failed'));
    const { bus } = fakeBus('verified report', undefined, '/fake-ws'); // non-empty wsRoot → storeRecalledFindings runs
    const results = await spawnRound('tab-parent', bus, [recallSpec('e2e/src', 'tab-w')], 'blocking', undefined, 2);
    expect(results[0]!.status).toBe('fulfilled'); // the recall SUCCEEDED …
    expect(getAgentRuns().getByTab('tab-w')?.state).toBe('finished'); // … and is NOT flipped to dead
  });

  it('preserves the prior error in the recall message (read before reopen clears it)', async () => {
    deadRunFor('e2e/src', 'tab-w', 'r1'); // run.error = 'provider transient error'
    const { bus, send } = fakeBus();
    await spawnRound('tab-parent', bus, [recallSpec('e2e/src', 'tab-w')], 'blocking', undefined, 2);
    const message = (send.mock.calls[0] as [string, string, string, string])[2];
    expect(message).toContain('provider transient error'); // priorError survives reopenRecalledRun
  });
});