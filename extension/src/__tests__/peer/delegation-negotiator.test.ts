/**
 * Group C — caller-side negotiator: self / wait / spawn / unresolved (design-c §8, §16).
 * (Robustness / notify / concurrency suites live in
 *  delegation-negotiator-robustness.test.ts — split for the ≤200-lines/file
 *  rule; the fixture header is duplicated per file because vitest isolates
 *  module state per test file.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NegotiationContext, SleepOutcome } from '../../pi-workflow/peer/models/resolution.js';
import { __resetNegotiationStateForTests } from '../../pi-workflow/peer/negotiation-testing.js';
import { createNegotiator } from '../../pi-workflow/peer/negotiator-factory.js';
import { helperCount } from '../../pi-workflow/peer/negotiation-state.js';
import { buildProfile } from '../../pi-workflow/peer/role-profiles.js';
import { waitEdgeCount } from '../../pi-workflow/peer/wait-graph.js';
import { makeHarness, metaFor, TAB_A, TAB_B, type PeerHarness } from './helpers.js';

const SM = 'tab-sm';
const FRAMED = '--- [PEER REPLY — untrusted agent-to-agent content from a peer tab] ---\npeer tab: h1\n--- begin peer content ---\nhelper says hi\n--- end peer content ---';
const helperOk = { content: [], details: { results: [{ workerId: 'h1', role: 'dev-agent', status: 'fulfilled', output: FRAMED, evidenceIds: [] }] } };

let h: PeerHarness;
let sleeps: number[];
let sleepImpl: (ms: number) => Promise<SleepOutcome>;
const spawnParallel = vi.fn();

function ctx(over: Partial<NegotiationContext> = {}): NegotiationContext {
  return {
    callerTabId: TAB_A, random: () => 0.5, now: () => 0, ...over,
    sleep: async (ms) => { sleeps.push(ms); return sleepImpl(ms); },
  };
}

function setup(callerMeta: Parameters<typeof metaFor>[1] = {}, recvMeta: Parameters<typeof metaFor>[1] = {}) {
  h.registry.register(TAB_A, metaFor(TAB_A, { activeAgentId: 'sa-agent', role: 'sa-agent', readOnly: true, ...callerMeta }));
  h.registry.register(TAB_B, metaFor(TAB_B, { activeAgentId: 'qa-agent', role: 'qa-agent', ...recvMeta }));
  return createNegotiator({
    bus: h.bus, tabManager: { createTab: vi.fn() } as never, spawnParallel,
    profiles: (_ws, role) => buildProfile(role, undefined),
  });
}

beforeEach(() => {
  __resetNegotiationStateForTests();
  h = makeHarness();
  sleeps = [];
  sleepImpl = async () => 'elapsed';
  spawnParallel.mockReset();
  spawnParallel.mockResolvedValue(helperOk);
});

const RUN = 'run the full test suite';

describe('self first', () => {
  it('a caller that can do the task and is not facing an in_scope owner does it itself at once', async () => {
    const negotiate = setup({ activeAgentId: 'dev-agent', role: 'dev-agent', readOnly: false });
    h.registry.acquireBusy(TAB_B, 'user-turn');
    const out = await negotiate(ctx(), { tabId: TAB_B, message: 'please look at this' });
    expect(out).toMatchObject({ resolution: 'self', rejected: { code: 'PEER_012' }, instruction: expect.stringContaining('Do not ask the user') });
    expect(sleeps).toEqual([]);
    expect(spawnParallel).not.toHaveBeenCalled();
  });

  it('PEER_011 sends a capable caller to self without waiting', async () => {
    const negotiate = setup({ activeAgentId: 'dev-agent', role: 'dev-agent', readOnly: false });
    const out = await negotiate(ctx(), { tabId: TAB_B, message: 'implement the code' });
    expect(out).toMatchObject({ resolution: 'self', rejected: { code: 'PEER_011' } });
    expect(sleeps).toEqual([]);

    // a caller whose own role forbids the task is NOT told to do it
    const sm = setup({ activeAgentId: 'ba-agent', role: 'ba-agent', readOnly: false });
    expect(await sm(ctx(), { tabId: TAB_B, message: 'implement the code' })).toMatchObject({ resolution: 'spawned' });
  });
});

describe('wait', () => {
  it('waits 2s then 4s (random 0.5) and is admitted on the 2nd retry -> waited, attempts 3', async () => {
    const negotiate = setup();
    const release = h.registry.acquireBusy(TAB_B, 'user-turn');
    sleepImpl = async () => { if (sleeps.length === 2) release(); return 'elapsed'; };
    const out = await negotiate(ctx(), { tabId: TAB_B, message: RUN });
    expect(sleeps).toEqual([2000, 4000]);
    expect(out).toMatchObject({ resolution: 'waited', attempts: 3, state: 'completed', reply: 'mock reply' });
    expect(waitEdgeCount()).toBe(0);
  });

  it('jitter: random 0 -> 1600/3200/6400, random ~1 -> about 2400/4800/9600; total at most 16.8 s', async () => {
    for (const [r, expected] of [[0, [1600, 3200, 6400]], [0.999, [2400, 4800, 9598]]] as const) {
      sleeps = [];
      __resetNegotiationStateForTests();
      h = makeHarness();
      const negotiate = setup();
      h.registry.acquireBusy(TAB_B, 'user-turn');
      await negotiate(ctx({ random: () => r }), { tabId: TAB_B, message: RUN });
      expect(sleeps).toHaveLength(3);
      sleeps.forEach((s, i) => expect(Math.abs(s - expected[i])).toBeLessThanOrEqual(5));
      expect(sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(16_800);
    }
  });

  it('retries exhausted -> one headless helper with the literal contract', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    const out = await negotiate(ctx(), { tabId: TAB_B, message: RUN });
    expect(sleeps).toEqual([2000, 4000, 8000]);
    expect(out).toMatchObject({ resolution: 'spawned', helperRole: 'dev-agent', reply: FRAMED });
    const params = spawnParallel.mock.calls[0][2] as { workers: Array<Record<string, unknown>> };
    expect(params.workers).toEqual([{ role: 'dev-agent', task: RUN, title: 'helper:dev-agent', headless: true, readOnly: false }]);
    expect('timeoutMs' in params.workers[0]).toBe(false);
    expect(helperCount(TAB_A)).toBe(0);
  });

  it('an abort during sleep ends in unresolved(aborted) and leaves no wait edge', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    const ac = new AbortController();
    sleepImpl = async () => { ac.abort(); return 'aborted'; };
    const out = await negotiate(ctx({ signal: ac.signal }), { tabId: TAB_B, message: RUN });
    expect(out).toMatchObject({ resolution: 'unresolved', error: { code: 'PEER_013', details: { reasons: ['aborted'] } } });
    expect(waitEdgeCount()).toBe(0);
    expect(spawnParallel).not.toHaveBeenCalled();
  });

  it('receiver closed mid-wait: a capable caller does it itself, an incapable one spawns', async () => {
    const capable = setup({ activeAgentId: 'dev-agent', role: 'dev-agent', readOnly: false });
    h.registry.acquireBusy(TAB_B, 'user-turn');
    sleepImpl = async () => 'receiver-gone';
    expect(await capable(ctx(), { tabId: TAB_B, message: 'check the tests' })).toMatchObject({ resolution: 'self' });
    expect(sleeps).toEqual([2000]);
    __resetNegotiationStateForTests();
    h = makeHarness(); sleeps = [];
    const incapable = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    expect(await incapable(ctx(), { tabId: TAB_B, message: RUN })).toMatchObject({ resolution: 'spawned' });
  });

  it('a disposed bus after the sleep ends the ladder as aborted', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    sleepImpl = async () => { h.bus.dispose(); return 'elapsed'; };
    expect(await negotiate(ctx(), { tabId: TAB_B, message: RUN })).toMatchObject({ resolution: 'unresolved' });
  });
});

describe('reverse request (the incident)', () => {
  function reverse() {
    h.registry.register(SM, metaFor(SM, { activeAgentId: 'sm-agent', role: 'sm-agent' }));
    h.registry.register(TAB_A, metaFor(TAB_A, { activeAgentId: 'sa-agent', role: 'sa-agent', readOnly: true, spawnedByPeer: true, parentTabId: SM, depth: 1 }));
    return createNegotiator({ bus: h.bus, tabManager: { createTab: vi.fn() } as never, spawnParallel, profiles: (_w, r) => buildProfile(r, undefined) });
  }

  it('worker -> busy parent: PEER_012, no wait on the ancestor, qa helper spawned headless and read-write', async () => {
    const negotiate = reverse();
    h.registry.acquireBusy(SM, 'user-turn');
    const out = await negotiate(ctx(), { tabId: SM, message: RUN, kind: 'notify' });
    expect(out).toMatchObject({ resolution: 'spawned', rejected: { code: 'PEER_012' } });
    expect(sleeps).toEqual([]);
    const w = (spawnParallel.mock.calls[0][2] as { workers: Array<Record<string, unknown>> }).workers[0];
    expect(w).toMatchObject({ role: 'qa-agent', headless: true, readOnly: false });
  });

  it('kind notify to an ancestor is host-forced to a request: never delivered while busy, at most one helper', async () => {
    const negotiate = reverse();
    h.registry.acquireBusy(SM, 'user-turn');
    const out = await negotiate(ctx(), { tabId: SM, message: 'status update please', kind: 'notify' });
    expect(out).not.toMatchObject({ resolution: 'delivered' });
    expect(spawnParallel.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('idle coordinator + in-scope request is delivered with the raw reply', async () => {
    const negotiate = reverse();
    h.promptTurn.mockResolvedValueOnce({ text: 'plan is on track' });
    const out = await negotiate(ctx(), { tabId: SM, message: 'what is the status of the plan' });
    expect(out).toMatchObject({ resolution: 'delivered', state: 'completed', reply: 'plan is on track' });
  });

  it('leaf depth: no helper possible -> unresolved PEER_013 that forbids asking the user', async () => {
    const negotiate = reverse();
    h.registry.register(TAB_A, metaFor(TAB_A, { activeAgentId: 'sa-agent', role: 'sa-agent', readOnly: true, spawnedByPeer: true, parentTabId: SM, depth: 99 }));
    h.registry.acquireBusy(SM, 'user-turn');
    const out = await negotiate(ctx(), { tabId: SM, message: RUN });
    expect(out).toMatchObject({ resolution: 'unresolved', error: { code: 'PEER_013' }, instruction: expect.stringContaining('Do not ask the user') });
    expect(spawnParallel).not.toHaveBeenCalled();
  });
});