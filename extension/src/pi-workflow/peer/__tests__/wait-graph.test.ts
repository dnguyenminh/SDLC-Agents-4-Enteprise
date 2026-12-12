/**
 * Group C — wait graph, helper counters, cleanup listener and send/abort races (design-c §8.2a, §8.4).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PeerBus } from '../bus.js';
import { AntiLoopGuards } from '../guards.js';
import { __resetNegotiationStateForTests } from '../negotiation-testing.js';
import { ensureCleanupListener, helperCount, helperSlotFree, releaseHelper, reserveHelper } from '../negotiation-state.js';
import { realSleep } from '../negotiation-sleep.js';
import { PeerRegistry } from '../registry.js';
import { ABORTED, raceAbort } from '../send-abort.js';
import { PeerTaskManager } from '../task-manager.js';
import { PeerThreadStore } from '../threads.js';
import type { PeerTask } from '../types.js';
import { addWait, receiverGonePromise, receiverWaitingOnCaller, removeTabEdges, waitEdgeCount } from '../wait-graph.js';

const task = (id: string, from: string, to: string, over: Partial<PeerTask> = {}): PeerTask => ({
  taskId: id, fromTabId: from, toTabId: to, message: 'm', mode: 'blocking', state: 'running', createdAt: 'now', ...over,
});

function makeBus(): PeerBus {
  const registry = new PeerRegistry();
  return new PeerBus({
    registry, guards: new AntiLoopGuards(), tasks: new PeerTaskManager(), threads: new PeerThreadStore(),
    gateway: { ensureSessionHost: vi.fn(), evictSessionHost: vi.fn() } as never, dispatch: async () => undefined,
  });
}

beforeEach(() => __resetNegotiationStateForTests());

describe('task-manager edges', () => {
  it('activeEdgesFrom includes queued/running BLOCKING tasks only; hasActiveTask is mode-agnostic', () => {
    const tm = new PeerTaskManager();
    tm.create(task('t1', 'A', 'B', { state: 'queued' }));
    tm.create(task('t2', 'A', 'C', { mode: 'async' }));
    tm.create(task('t3', 'A', 'D'));
    tm.setCompleted('t3', 'done');
    expect(tm.activeEdgesFrom('A')).toEqual(['B']);
    expect(tm.hasActiveTask('A', 'C')).toBe(true);
    expect(tm.hasActiveTask('A', 'D')).toBe(false);
    expect(tm.latestActiveTaskId('A', 'B')).toBe('t1');
    expect(tm.latestActiveTaskId('A', 'D')).toBeUndefined();
  });
});

describe('wait graph', () => {
  it('per-wait tokens: removing one wait leaves the other', () => {
    const r1 = addWait('A', 'B');
    addWait('A', 'C');
    r1();
    expect(waitEdgeCount()).toBe(1);
  });

  it('reachability over delivered blocking edges: A->B, B->C, C asks A', () => {
    const tm = new PeerTaskManager();
    tm.create(task('t1', 'A', 'B'));
    tm.create(task('t2', 'B', 'C'));
    expect(receiverWaitingOnCaller(tm, 'A', 'C')).toBe(true);
    expect(receiverWaitingOnCaller(tm, 'C', 'A')).toBe(false);
  });

  it('async edges do not count; ladder wait edges do (mutual ladders)', () => {
    const tm = new PeerTaskManager();
    tm.create(task('t1', 'A', 'B', { mode: 'async' }));
    expect(receiverWaitingOnCaller(tm, 'A', 'B')).toBe(false);
    addWait('B', 'A');
    expect(receiverWaitingOnCaller(tm, 'B', 'A')).toBe(true);
    expect(receiverWaitingOnCaller(tm, 'A', 'B')).toBe(false);
    addWait('A', 'B');
    expect(receiverWaitingOnCaller(tm, 'A', 'B')).toBe(true);
  });

  it('a cycle terminates (visited set) and removeTabEdges clears both directions', () => {
    const tm = new PeerTaskManager();
    tm.create(task('t1', 'A', 'B'));
    tm.create(task('t2', 'B', 'A'));
    expect(receiverWaitingOnCaller(tm, 'A', 'Z')).toBe(false);
    addWait('X', 'A');
    addWait('A', 'Y');
    removeTabEdges('A');
    expect(waitEdgeCount()).toBe(0);
  });

  it('receiverGonePromise resolves on deregistration, immediately for an unknown tab, and disposes its listener', async () => {
    const bus = makeBus();
    bus.deps.registry.register('R', { workspaceRoot: '/', providerId: '', configuredModelId: '', activeAgentId: '', agentName: 'r', role: '', capabilities: [], model: '', status: 'idle' });
    const before = bus.listenerCount('peer:deregistered');
    const g = receiverGonePromise(bus, 'R');
    expect(bus.listenerCount('peer:deregistered')).toBe(before + 1);
    bus.deps.registry.deregister('R');
    await expect(g.promise).resolves.toBe('receiver-gone');
    g.dispose();
    expect(bus.listenerCount('peer:deregistered')).toBe(before);
    await expect(receiverGonePromise(bus, 'nobody').promise).resolves.toBe('receiver-gone');
  });
});

describe('negotiation state', () => {
  it('helper counters reserve and release; the cap is 2', () => {
    reserveHelper('c'); reserveHelper('c');
    expect(helperSlotFree('c')).toBe(false);
    releaseHelper('c');
    expect(helperCount('c')).toBe(1);
    releaseHelper('c'); releaseHelper('c');
    expect(helperCount('c')).toBe(0);
  });

  it('the cleanup listener is added once per bus and cleans counters and edges on deregistration', () => {
    const a = makeBus(); const b = makeBus();
    const base = a.listenerCount('peer:deregistered');
    ensureCleanupListener(a); ensureCleanupListener(a); ensureCleanupListener(a);
    expect(a.listenerCount('peer:deregistered')).toBe(base + 1);
    ensureCleanupListener(b);
    expect(b.listenerCount('peer:deregistered')).toBeGreaterThan(0);
    reserveHelper('T'); addWait('T', 'U');
    a.emit('peer:deregistered', { tabId: 'T' });
    expect(helperCount('T')).toBe(0);
    expect(waitEdgeCount()).toBe(0);
  });

  it('the shared reset clears wait graph and counters', () => {
    reserveHelper('c'); addWait('A', 'B');
    __resetNegotiationStateForTests();
    expect(helperCount('c')).toBe(0);
    expect(waitEdgeCount()).toBe(0);
  });
});

describe('raceAbort / realSleep', () => {
  it('returns ABORTED without calling work when already aborted; plain work without a signal', async () => {
    const ac = new AbortController(); ac.abort();
    const work = vi.fn().mockResolvedValue(1);
    expect(await raceAbort(ac.signal, work, 't')).toBe(ABORTED);
    expect(work).not.toHaveBeenCalled();
    expect(await raceAbort(undefined, work, 't')).toBe(1);
  });

  it('abort wins over a never-settling work, swallows its late rejection and removes its listener', async () => {
    const ac = new AbortController();
    const spy = vi.spyOn(ac.signal, 'removeEventListener');
    let reject!: (e: Error) => void;
    const p = raceAbort(ac.signal, () => new Promise((_, r) => { reject = r; }), 't');
    ac.abort();
    expect(await p).toBe(ABORTED);
    expect(spy).toHaveBeenCalled();
    reject(new Error('late'));
    await new Promise((r) => setImmediate(r));
  });

  it('a rejection BEFORE abort propagates to the caller', async () => {
    const ac = new AbortController();
    await expect(raceAbort(ac.signal, () => Promise.reject(new Error('x')), 't')).rejects.toThrow('x');
  });

  it('realSleep reports elapsed, aborted and receiver-gone and leaves no timers or listeners', async () => {
    vi.useFakeTimers();
    const p1 = realSleep(100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(p1).resolves.toBe('elapsed');
    const ac = new AbortController();
    const p2 = realSleep(1000, { signal: ac.signal });
    ac.abort();
    await expect(p2).resolves.toBe('aborted');
    await expect(realSleep(1000, { until: Promise.resolve('receiver-gone') })).resolves.toBe('receiver-gone');
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
