/**
 * SA4E-445 — AwaitingChildren tracker (worker-as-coordinator).
 *
 * A worker W that spawns subagents must NOT settle until every child settles;
 * the children's consolidated summary is then injected as a CONTINUATION
 * self-turn so W can synthesize its final report. This map is the system-owned
 * state for that wait (the model never writes it).
 */
import type { PeerTaskManager } from './task-manager.js';

interface PendingChildren {
  childTaskIds: Set<string>;
  /** SA4E-445: undefined when the parent task is unknown (no continuation link). */
  originalTaskId?: string;
  awaitingSince: number;
}

const pending = new Map<string, PendingChildren>(); // key = parentTabId (W)
const timers = new Map<string, NodeJS.Timeout>();

/**
 * SA4E-445: side effect of the tracker state — the coordinator gate must be
 * CLOSED while children run and OPEN otherwise. The runtime injects the
 * applier (session-host active-tool set); tests can inject a spy.
 */
type GateApplier = (parentTabId: string, closed: boolean) => void;
let gateApplier: GateApplier | undefined;

/** Wire the host-level gate applier (runtime.ts); pass undefined on teardown. */
export function setGateApplier(fn: GateApplier | undefined): void {
  gateApplier = fn;
}

/** Best-effort: the gate must never break spawn/settle. */
function applyGate(tabId: string, closed: boolean): void {
  if (!tabId) return;
  try { gateApplier?.(tabId, closed); } catch { /* best-effort */ }
}

/** Arm the AWAITING_CHILDREN watchdog for a tab (replaces any prior timer). */
export function armAwaitingWatchdog(tabId: string, ms: number, onTimeout: () => void): void {
  clearAwaitingWatchdog(tabId);
  if (ms <= 0) return;
  const t = setTimeout(() => { timers.delete(tabId); onTimeout(); }, ms);
  if (t.unref) t.unref();
  timers.set(tabId, t);
}

/** Clear the AWAITING_CHILDREN watchdog for a tab. */
export function clearAwaitingWatchdog(tabId: string): void {
  const t = timers.get(tabId);
  if (t) clearTimeout(t);
  timers.delete(tabId);
}

/** Record the children a worker spawned (idempotent per child task id). */
export function registerChildren(
  parentTabId: string,
  originalTaskId: string | undefined,
  childTaskIds: string[],
): void {
  if (!parentTabId || childTaskIds.length === 0) return;
  const cur = pending.get(parentTabId);
  const entry: PendingChildren = cur ?? { childTaskIds: new Set(), originalTaskId: originalTaskId || undefined, awaitingSince: Date.now() };
  for (const id of childTaskIds) entry.childTaskIds.add(id);
  pending.set(parentTabId, entry);
  applyGate(parentTabId, true); // coordinator gate: no poll/explore while waiting
}

/** True when the tab still has queued/running children. */
export function hasPendingChildren(
  parentTabId: string,
  tasks?: PeerTaskManager,
): boolean {
  const entry = pending.get(parentTabId);
  if (!entry) return false;
  if (tasks) {
    for (const id of entry.childTaskIds) {
      const st = tasks.get(id)?.state;
      if (st === 'queued' || st === 'running') return true;
    }
    return false; // all children terminal
  }
  return entry.childTaskIds.size > 0;
}

/**
 * Mark one child settled. Returns TRUE when it was the LAST pending child
 * (caller should then enqueue the continuation for the parent).
 */
export function childSettled(parentTabId: string, childTaskId: string): boolean {
  const entry = pending.get(parentTabId);
  if (!entry) return false;
  const removed = entry.childTaskIds.delete(childTaskId);
  return removed && entry.childTaskIds.size === 0;
}

/** Pending info (original task id + awaiting timestamp) for the watchdog. */
export function pendingInfo(parentTabId: string): PendingChildren | undefined {
  return pending.get(parentTabId);
}

/** Clear the tracker for a tab (settled / closed / cancelled). */
export function clearChildren(parentTabId: string): void {
  applyGate(parentTabId, false); // children settled → coordinator may act again
  pending.delete(parentTabId);
  clearAwaitingWatchdog(parentTabId);
}

/** Drop all (teardown / tests). */
export function resetChildren(): void {
  for (const tabId of pending.keys()) applyGate(tabId, false);
  pending.clear();
}