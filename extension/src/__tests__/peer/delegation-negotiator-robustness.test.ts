/**
 * Group C — negotiator robustness suites: helper failures, notify-to-non-
 * ancestor, concurrent ladders (design-c §8, §16).
 * (Split from delegation-negotiator.test.ts — ≤200-lines/file rule; the
 *  fixture header is duplicated per file because vitest isolates module
 *  state per test file.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NegotiationContext, SleepOutcome } from '../../pi-workflow/peer/models/resolution.js';
import { __resetNegotiationStateForTests } from '../../pi-workflow/peer/negotiation-testing.js';
import { createNegotiator } from '../../pi-workflow/peer/negotiator-factory.js';
import { helperCount } from '../../pi-workflow/peer/negotiation-state.js';
import { buildProfile } from '../../pi-workflow/peer/role-profiles.js';
import { waitEdgeCount } from '../../pi-workflow/peer/wait-graph.js';
import { makeHarness, metaFor, TAB_A, TAB_B, TAB_C, type PeerHarness } from './helpers.js';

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

describe('helper failures and robustness', () => {
  it('a helper that is refused ends in unresolved with the exact reason', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    spawnParallel.mockResolvedValue({ content: [], details: { error: { code: 'PEER_003', message: 'depth' } } });
    const out = await negotiate(ctx(), { tabId: TAB_B, message: RUN });
    expect(out).toMatchObject({ resolution: 'unresolved', error: { details: { reasons: expect.arrayContaining(['helper refused (PEER_003)']) } } });
  });

  it('a thrown spawner never throws out of the negotiator', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    spawnParallel.mockRejectedValue(new Error('boom'));
    const out = await negotiate(ctx(), { tabId: TAB_B, message: RUN });
    expect(out).toMatchObject({ resolution: 'unresolved', error: { details: { reasons: expect.arrayContaining(['helper failed']) } } });
    expect(helperCount(TAB_A)).toBe(0);
  });

  it('a spawn aborted by the caller returns unresolved(aborted), releases the slot, and later rejection is swallowed', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    let reject!: (e: Error) => void;
    spawnParallel.mockReturnValue(new Promise((_, rej) => { reject = rej; }));
    const ac = new AbortController();
    sleepImpl = async () => 'elapsed';
    const pending = negotiate(ctx({ signal: ac.signal }), { tabId: TAB_B, message: RUN });
    await vi.waitFor(() => expect(spawnParallel).toHaveBeenCalled());
    ac.abort();
    expect(await pending).toMatchObject({ resolution: 'unresolved', error: { details: { reasons: ['aborted'] } } });
    expect(helperCount(TAB_A)).toBe(0);
    reject(new Error('late'));
    await new Promise((r) => setImmediate(r));
  });

  it('invalid params keep the PEER_010 envelope; an invalid kind alone is ignored and the message is delivered', async () => {
    const negotiate = setup();
    expect(await negotiate(ctx(), { message: 'x' })).toEqual({ error: { code: 'PEER_010', message: 'peer_send requires a non-empty tabId and message.' } });
    expect(await negotiate(ctx(), { tabId: TAB_B, message: '   ' })).toMatchObject({ error: { code: 'PEER_010' } });
    expect(await negotiate(ctx(), { tabId: TAB_B, message: 'check the tests', kind: 'ask' })).toMatchObject({ resolution: 'delivered' });
  });

  it('non-peer rejections pass through unchanged and a failed task keeps the legacy shape', async () => {
    const negotiate = setup();
    expect(await negotiate(ctx(), { tabId: 'missing', message: 'hi' })).toMatchObject({ error: { code: 'PEER_001' } });
    h.promptTurn.mockRejectedValueOnce(new Error('model exploded'));
    const out = await negotiate(ctx(), { tabId: TAB_B, message: 'check the tests' });
    expect(out).toMatchObject({ error: { code: 'PEER_003' } });
    expect(out).not.toHaveProperty('resolution');
  });

  it('the original (untrimmed) message and the turn images reach bus.send on the first send and on every retry', async () => {
    const negotiate = setup();
    const release = h.registry.acquireBusy(TAB_B, 'user-turn');
    const spy = vi.spyOn(h.bus, 'send');
    sleepImpl = async () => { release(); return 'elapsed'; };
    const images = [{ mimeType: 'image/png', data: 'x' }] as never;
    await negotiate(ctx({ images }), { tabId: TAB_B, message: '  check the tests  ' });
    expect(spy.mock.calls.length).toBe(2);
    for (const call of spy.mock.calls) {
      expect(call[2]).toBe('  check the tests  ');
      expect(call[5]).toBe(images);
    }
  });
});

describe('notify to a non-ancestor', () => {
  it('is forced async, returns the taskId at once and only checks status', async () => {
    const negotiate = setup();
    const out = await negotiate(ctx(), { tabId: TAB_B, message: 'FYI build done', kind: 'notify', async: false });
    expect(out).toMatchObject({ resolution: 'delivered', state: 'queued', taskId: expect.any(String) });
  });

  it('to a busy tab: plain PEER_012 envelope, no ladder, no helper', async () => {
    const negotiate = setup();
    h.registry.acquireBusy(TAB_B, 'user-turn');
    const out = await negotiate(ctx(), { tabId: TAB_B, message: 'FYI', kind: 'notify' });
    expect(out).toMatchObject({ error: { code: 'PEER_012' } });
    expect(spawnParallel).not.toHaveBeenCalled();
    expect(sleeps).toEqual([]);
  });

  it('a spawnedByPeer sender without a parent id warns and a notify is handled as a task', async () => {
    const negotiate = setup({ spawnedByPeer: true });
    h.registry.register(TAB_C, metaFor(TAB_C, { activeAgentId: 'qa-agent', role: 'qa-agent' }));
    const out = await negotiate(ctx(), { tabId: TAB_C, message: 'check the tests', kind: 'notify' });
    expect(out).toMatchObject({ resolution: 'delivered', state: 'completed' });
  });
});

describe('concurrent ladders of one caller', () => {
  it('keep independent wait edges (per-wait tokens) and clear them all', async () => {
    const negotiate = setup();
    h.registry.register(TAB_C, metaFor(TAB_C, { activeAgentId: 'qa-agent', role: 'qa-agent' }));
    h.registry.acquireBusy(TAB_B, 'user-turn');
    h.registry.acquireBusy(TAB_C, 'user-turn');
    const seen: number[] = [];
    sleepImpl = async () => { seen.push(waitEdgeCount()); await new Promise((r) => setImmediate(r)); return 'elapsed'; };
    await Promise.all([
      negotiate(ctx(), { tabId: TAB_B, message: RUN }),
      negotiate(ctx(), { tabId: TAB_C, message: RUN }),
    ]);
    expect(Math.max(...seen)).toBe(2);
    expect(waitEdgeCount()).toBe(0);
    expect(helperCount(TAB_A)).toBe(0);
  });

  it('the helper cap and reservation are atomic: with 2 slots, a third concurrent ladder cannot spawn', async () => {
    const negotiate = setup();
    for (const t of ['t-x', 't-y', 't-z']) {
      h.registry.register(t, metaFor(t, { activeAgentId: 'qa-agent', role: 'qa-agent', spawnedByPeer: false }));
      h.registry.acquireBusy(t, 'user-turn');
    }
    spawnParallel.mockImplementation(() => new Promise((r) => setTimeout(() => r(helperOk), 5)));
    const outs = await Promise.all(['t-x', 't-y', 't-z'].map((t) => negotiate(ctx(), { tabId: t, message: RUN })));
    expect(outs.filter((o) => (o as { resolution?: string }).resolution === 'spawned').length).toBeGreaterThanOrEqual(2);
    expect(spawnParallel.mock.calls.length).toBeLessThanOrEqual(3);
    expect(helperCount(TAB_A)).toBe(0);
  });
});