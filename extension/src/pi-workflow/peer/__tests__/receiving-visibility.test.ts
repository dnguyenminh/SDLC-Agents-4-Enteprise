/**
 * SA4E-369 AC4 — RECEIVING-tab visibility (manual UAT 2026-10-24: "tab nhận
 * không có gì cả" — the bus emitted peer:inbound but nothing subscribed, so
 * badge/prefix/reply never rendered). Locks the full chain:
 *   bus.beginSend → 'peer:inbound' (badge + prefix payload, preview capped)
 *   dispatch.runTurn → 'peer:turn-settled' (reply row / curated failure)
 *   peer-inbound-bridge → chat:peerInbound / chat:peerTurnSettled to webview
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PeerBus } from '../bus.js';
import { dispatchPeerTurn } from '../dispatch.js';
import { initPeerRuntime, peekPeerRuntime, resetPeerRuntime } from '../runtime.js';
import { wirePeerInboundBridge } from '../../../chat-panel/peer-inbound-bridge.js';
import type { PeerInboundEvent, PeerToolLiveEvent, PeerTurnSettledEvent } from '../types.js';
import { makeHarness, metaFor, TAB_A, TAB_B, flushTurn } from '../../../__tests__/peer/helpers.js';

vi.mock('vscode', () => ({}));

function busHarness() {
  return makeHarness({ promptTurn: vi.fn(async () => ({ text: 'review done' })) });
}

describe('peer:inbound — badge/prefix payload (AC4)', () => {
  it('BUS-01: beginSend emits peer:inbound with agentName + capped first-line preview', async () => {
    const h = busHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const events: PeerInboundEvent[] = [];
    h.bus.on('peer:inbound', (e: PeerInboundEvent) => events.push(e));

    const long = 'first line of a very long task\nsecond line';
    await h.bus.send(TAB_A, TAB_B, long, 'blocking', 'agent');
    await flushTurn();

    expect(events).toHaveLength(1);
    expect(events[0].tabId).toBe(TAB_B);
    expect(events[0].fromTabId).toBe(TAB_A);
    expect(events[0].taskId).toMatch(/^t-/);
    expect(events[0].agentName).toBe(`Agent ${TAB_A.toUpperCase()}`);
    expect(events[0].preview).toBe('first line of a very long task');
  });
});

describe('peer:turn-settled — reply/failure rows (AC4)', () => {
  it('SETTLED-01: completed turn → { ok: true, text } for the receiving tab', async () => {
    const h = busHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const settled: PeerTurnSettledEvent[] = [];
    h.bus.on('peer:turn-settled', (e: PeerTurnSettledEvent) => settled.push(e));

    await h.bus.send(TAB_A, TAB_B, 'do the review', 'blocking', 'agent');
    await flushTurn();

    expect(settled).toHaveLength(1);
    expect(settled[0].ok).toBe(true);
    expect(settled[0].tabId).toBe(TAB_B);
    expect(settled[0].text).toBe('review done');
  });

  it('SETTLED-02: failing turn → { ok: false, error } (curated)', async () => {
    const h = makeHarness({ promptTurn: vi.fn(async () => { throw new Error('boom /internal/path'); }) });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const settled: PeerTurnSettledEvent[] = [];
    h.bus.on('peer:turn-settled', (e: PeerTurnSettledEvent) => settled.push(e));

    await expect(h.bus.send(TAB_A, TAB_B, 'do the review', 'blocking', 'agent')).resolves.toBeTruthy();
    await flushTurn();

    expect(settled).toHaveLength(1);
    expect(settled[0].ok).toBe(false);
    expect(settled[0].error?.code).toBe('PEER_003');
    // SEC-04: raw internals never cross the surface — curated copy only.
    expect(settled[0].error?.message).not.toContain('/internal/path');
  });
});

// SA4E-445 regression: dispatch must WIRE the worker's tool-event callback
// through to the bus — without it the tab transcript showed 0 tool calls.
describe('peer:tool-live — worker tool activity (SA4E-445)', () => {
  it('DISPATCH-TOOL-01: promptTurn tool events are emitted on the bus with the worker tabId', async () => {
    const seen: PeerToolLiveEvent[] = [];
    const h = makeHarness({
      promptTurn: vi.fn(async (_text: string, _opts?: unknown, onToolEvent?: (e: unknown) => void) => {
        onToolEvent?.({ phase: 'start', id: 'tc-9', name: 'read', args: { path: 'a.ts' } });
        onToolEvent?.({ phase: 'end', id: 'tc-9', name: 'read', result: 'contents' });
        return { text: 'done' };
      }),
    });
    h.bus.on('peer:tool-live', (e: PeerToolLiveEvent) => seen.push(e));
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));

    await h.bus.send(TAB_A, TAB_B, 'review the file', 'blocking', 'agent');
    await flushTurn();

    expect(seen).toHaveLength(2);
    expect(seen[0].tabId).toBe(TAB_B);
    expect(seen[0].event.phase).toBe('start');
    expect(seen[1].event.phase).toBe('end');
    expect(seen[1].event.result).toBe('contents');
  });
});

describe('peer-inbound-bridge — bus → webview forwarding (AC4)', () => {
  beforeEach(() => {
    resetPeerRuntime();
  });

  it('BRIDGE-01: wires ONE subscription and forwards both events to sendToWebview', () => {
    initPeerRuntime(); // real runtime + real bus
    const sendToWebview = vi.fn();
    wirePeerInboundBridge(sendToWebview);

    const bus = peekPeerRuntime()!.bus as PeerBus;
    bus.emit('peer:inbound', { tabId: 't-b', fromTabId: 't-a', taskId: 't-1', agentName: 'Peer A', preview: 'review please' });
    bus.emit('peer:turn-settled', { tabId: 't-b', taskId: 't-1', ok: true, text: 'done' });

    expect(sendToWebview).toHaveBeenCalledTimes(2);
    expect(sendToWebview).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: 'chat:peerInbound', tabId: 't-b', fromAgentName: 'Peer A', preview: 'review please',
    }));
    expect(sendToWebview).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: 'chat:peerTurnSettled', tabId: 't-b', ok: true, text: 'done',
    }));
  });

  it('BRIDGE-02: re-wiring replaces the previous subscription (single-slot, no stacking)', () => {
    initPeerRuntime();
    const first = vi.fn();
    const second = vi.fn();
    wirePeerInboundBridge(first);
    wirePeerInboundBridge(second); // latest panel wins

    const bus = peekPeerRuntime()!.bus as PeerBus;
    bus.emit('peer:inbound', { tabId: 't-b', fromTabId: 't-a', taskId: 't-2', agentName: 'X', preview: '' });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  // SA4E-445 regression: worker turns ran REAL tools but the tab transcript
  // showed only task + reply ("0 tool calls" in exports) — the dispatch loop
  // never forwarded tool events and the bridge never subscribed to them.
  it('BRIDGE-03: forwards peer:tool-live as chat:toolCall/toolCallUpdate stamped with the worker tab', () => {
    initPeerRuntime();
    const sendToWebview = vi.fn();
    wirePeerInboundBridge(sendToWebview);

    const bus = peekPeerRuntime()!.bus as PeerBus;
    bus.emit('peer:tool-live', {
      tabId: 't-worker',
      event: { phase: 'start', id: 'tc-1', name: 'grep_search', args: { query: 'foo' } },
    } as PeerToolLiveEvent);
    bus.emit('peer:tool-live', {
      tabId: 't-worker',
      event: { phase: 'end', id: 'tc-1', name: 'grep_search', isError: false, result: '3 matches' },
    } as PeerToolLiveEvent);

    expect(sendToWebview).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: 'chat:toolCall',
      originTabId: 't-worker',
      toolCall: expect.objectContaining({ id: 'tc-1', name: 'grep_search', status: 'running' }),
    }));
    expect(sendToWebview).toHaveBeenNthCalledWith(2, expect.objectContaining({
      type: 'chat:toolCallUpdate',
      originTabId: 't-worker',
      id: 'tc-1',
      status: 'completed',
      result: '3 matches',
    }));
  });
});

// A4: worker thinking → bus `peer:thinking-live` → webview `chat:streamChunk{thinking}`.
describe('peer:thinking-live — worker reasoning (A4)', () => {
  beforeEach(() => {
    resetPeerRuntime();
  });
  it('DISPATCH-THINK-01: onThinking deltas reach the bus coalesced, stamped with the worker tabId', async () => {
    const seen: Array<{ tabId: string; text: string }> = [];
    const h = makeHarness({
      promptTurn: vi.fn(async (_t: string, _o?: unknown, _tool?: unknown, onThinking?: (t: string) => void) => {
        onThinking?.('I need to ');
        onThinking?.('read the config.');
        return { text: 'done' };
      }),
    });
    h.bus.on('peer:thinking-live', (e: { tabId: string; text: string }) => seen.push(e));
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    await h.bus.send(TAB_A, TAB_B, 'review the file', 'blocking', 'agent');
    await flushTurn();
    expect(seen.map((e) => e.text).join('')).toBe('I need to read the config.');
    expect(seen.every((e) => e.tabId === TAB_B)).toBe(true);
  });
  it('BRIDGE-04: peer:thinking-live → chat:streamChunk thinking stamped with originTabId', () => {
    initPeerRuntime();
    const sendToWebview = vi.fn();
    wirePeerInboundBridge(sendToWebview);
    const bus = peekPeerRuntime()!.bus as PeerBus;
    bus.emit('peer:thinking-live', { tabId: 't-worker', text: 'checking e2e/src' });
    expect(sendToWebview).toHaveBeenCalledWith(expect.objectContaining({
      type: 'chat:streamChunk', eventType: 'thinking', content: 'checking e2e/src', originTabId: 't-worker',
    }));
  });
  it('BRIDGE-05: malformed thinking payload is rejected (zod) and not forwarded', () => {
    initPeerRuntime();
    const sendToWebview = vi.fn();
    wirePeerInboundBridge(sendToWebview);
    const bus = peekPeerRuntime()!.bus as PeerBus;
    bus.emit('peer:thinking-live', { tabId: '', text: 'x' });
    expect(sendToWebview).not.toHaveBeenCalled();
  });
});
