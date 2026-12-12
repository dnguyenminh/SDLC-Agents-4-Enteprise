/**
 * Group C (design-c §8.4): who is waiting on whom. Two edge sources are read synchronously:
 * delivered BLOCKING tasks (`PeerTaskManager.activeEdgesFrom`) and ladder waits (`waitingOn`, below).
 * Used to avoid waiting on a receiver that is itself blocked on the caller (deadlock cut).
 */
import { getMaxPeerDepth } from './constants.js';
import type { PeerBus } from './bus.js';
import type { PeerTaskManager } from './task-manager.js';

/** caller -> (per-wait token -> target). Per-wait tokens so concurrent ladders never clobber each other. */
const waitingOn = new Map<string, Map<symbol, string>>();

/** Records a ladder wait edge; returns the remover for exactly this token. */
export function addWait(caller: string, target: string): () => void {
  const token = Symbol('wait');
  const inner = waitingOn.get(caller) ?? new Map<symbol, string>();
  inner.set(token, target);
  waitingOn.set(caller, inner);
  return () => {
    const m = waitingOn.get(caller);
    if (!m) return;
    m.delete(token);
    if (m.size === 0) waitingOn.delete(caller);
  };
}

/** Number of live ladder edges (diagnostics / tests). */
export function waitEdgeCount(): number {
  let n = 0;
  for (const m of waitingOn.values()) n += m.size;
  return n;
}

function neighboursOf(tasks: PeerTaskManager, node: string): string[] {
  return [...tasks.activeEdgesFrom(node), ...(waitingOn.get(node)?.values() ?? [])];
}

/**
 * True when `caller` is REACHABLE from `receiver` over delivered blocking tasks plus ladder waits.
 * `visited` makes the walk finite; the hop bound (`getMaxPeerDepth() + 4`, read at call time) is a cheap cut-off.
 */
export function receiverWaitingOnCaller(tasks: PeerTaskManager, receiver: string, caller: string): boolean {
  const maxHops = getMaxPeerDepth() + 4;
  const visited = new Set<string>([receiver]);
  let frontier = [receiver];
  for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
    const next: string[] = [];
    for (const node of frontier) {
      for (const n of neighboursOf(tasks, node)) {
        if (n === caller) return true;
        if (!visited.has(n)) { visited.add(n); next.push(n); }
      }
    }
    frontier = next;
  }
  return false;
}

/** Resolves 'receiver-gone' when the receiver deregisters (immediately if it already has). */
export function receiverGonePromise(bus: PeerBus, receiverTabId: string): { promise: Promise<'receiver-gone'>; dispose: () => void } {
  let dispose: () => void = () => undefined;
  const promise = new Promise<'receiver-gone'>((resolve) => {
    if (!bus.deps.registry.has(receiverTabId)) { resolve('receiver-gone'); return; }
    const handler = (e: { tabId: string }): void => { if (e.tabId === receiverTabId) resolve('receiver-gone'); };
    bus.on('peer:deregistered', handler);
    dispose = () => { bus.off('peer:deregistered', handler); };
  });
  return { promise, dispose: () => dispose() };
}

/** Drops every edge from or to a tab (called on `peer:deregistered`). */
export function removeTabEdges(tabId: string): void {
  waitingOn.delete(tabId);
  for (const [caller, inner] of waitingOn) {
    for (const [token, target] of inner) if (target === tabId) inner.delete(token);
    if (inner.size === 0) waitingOn.delete(caller);
  }
}

export function resetWaitGraph(): void {
  waitingOn.clear();
}
