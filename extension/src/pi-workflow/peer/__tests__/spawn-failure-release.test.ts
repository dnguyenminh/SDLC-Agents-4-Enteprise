/**
 * SA4E-445 fix #7 — a FAILED spawn releases the scope it claimed.
 *
 * The scope ownership is claimed BEFORE the worker tab exists, so the claim is
 * a lock taken earlier than the work it protects. If the tab creation, the
 * brief or the dispatch throws, the run would stay 'spawning'/'running'
 * FOREVER and the scope would stay locked: neither the parent (recreate once)
 * nor a later legitimate review of that scope could ever claim it
 * (DUPLICATE_SCOPE) — an invisible deadlock.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool, buildPeerSpawnTabTool } from '../tab-tools.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { scopeOwner } from '../scope-ownership.js';

const TIMEOUT_ENV = 'SDLC_BLOCKING_SPAWN_TIMEOUT_MS';
const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);
/** Sleep helper (the worker stays alive while the blocking wait expires). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

beforeEach(() => resetAgentRuns());
afterEach(() => {
  resetAgentRuns();
  delete process.env[TIMEOUT_ENV];
});

describe('fix #7 — a failed spawn RELEASES the scope it claimed', () => {
  it('releases the scope when the dispatch fails after the claim', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    vi.spyOn(h.bus, 'send').mockRejectedValue(new Error('dispatch exploded'));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    await expect(tool.execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'review e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' }],
    })).rejects.toThrow();

    // The scope is free again — the parent may recreate the agent.
    expect(scopeOwner('e2e/src')).toBeUndefined();
    const runs = getAgentRuns().list({ scope: 'e2e/src' });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.state).toBe('dead');
  });

  it('releases the scope when the TAB creation fails after the claim', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus, {
      createTab: async () => { throw new Error('tab creation failed'); },
    } as never);

    await expect(tool.execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'review backend/src', title: 'qa → backend/src', scope: 'backend/src' }],
    })).rejects.toThrow();

    expect(scopeOwner('backend/src')).toBeUndefined();
    const runs = getAgentRuns().list({ scope: 'backend/src' });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.state).toBe('dead');
  });

  it('releases the scope of the workers spawned BEFORE the mid-loop failure', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    // The first dispatch succeeds, the second one explodes: the loop aborts
    // and closes the tabs of the already-spawned workers.
    let calls = 0;
    vi.spyOn(h.bus, 'send').mockImplementation(async () => {
      calls++;
      if (calls === 2) throw new Error('dispatch exploded');
      return { taskId: `task-${calls}` } as never;
    });
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    await expect(tool.execute('c1', {
      async: true,
      workers: [
        { role: 'qa-agent', task: 'review e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' },
        { role: 'security-agent', task: 'review backend/src', title: 'sec → backend/src', scope: 'backend/src' },
      ],
    })).rejects.toThrow();

    // BOTH scopes are free: the second one (the failure) AND the first one
    // (its tab was closed by the mid-loop cleanup).
    expect(scopeOwner('e2e/src')).toBeUndefined();
    expect(scopeOwner('backend/src')).toBeUndefined();
    expect(getAgentRuns().list({ scope: 'e2e/src' })[0]!.state).toBe('dead');
    expect(getAgentRuns().list({ scope: 'backend/src' })[0]!.state).toBe('dead');
  });

  it('releases the scope of a SINGLE spawn when its late reply lands', async () => {
    // The blocking wait expires (PEER_006) while the child is ALIVE: the scope
    // stays owned — correct. It MUST be released when the child ends, else the
    // scope is locked FOREVER and every later review of it is refused.
    process.env[TIMEOUT_ENV] = '60';
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);

    const res = await tool.execute('c1', {
      role: 'qa-agent', title: 'qa → e2e/src', scope: 'e2e/src', task: 'review e2e/src',
    });
    expect(parse(res).status).toBe('running');
    expect(scopeOwner('e2e/src')).toBeDefined();

    await vi.waitFor(() => {
      expect(scopeOwner('e2e/src')).toBeUndefined();
    }, { timeout: 5000, interval: 20 });
    expect(getAgentRuns().list({ scope: 'e2e/src' })[0]!.state).toBe('finished');
  });
});
