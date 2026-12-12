/**
 * SA4E-445 D1 — peer stop signal (the worker MUST really stop).
 *
 * UAT (2026-11-26) root cause: the worker watchdog only REJECTED the promise
 * and called `host.abort()`. The worker's turn kept running for hours after
 * the timeout (T4: timeout 12:04:25 → last tool 14:57:03): it kept spending
 * tokens, kept spawning children and kept sending pleas. `abort()` alone is
 * not enough — the abort can land between SDK runs (a lost race) and the
 * extension-side continuation loop is not part of the SDK run.
 *
 * This module is the extension-side stop flag: it is set BEFORE the abort, it
 * is checked by the worker work loop before every continuation, and it is
 * re-armed at every tool boundary (see dispatch.onToolEvent).
 *
 * Same shape as peer-cancel.ts (the user-cancel signal) — one flag per tab.
 */
export type PeerStopReason = 'timeout' | 'cancelled';

const stopped = new Map<string, PeerStopReason>();

/** Mark a tab as stopped (idempotent; the FIRST reason is kept). */
export function markPeerStopped(tabId: string, reason: PeerStopReason): void {
  if (!tabId) return;
  if (!stopped.has(tabId)) stopped.set(tabId, reason);
}

/** True when the tab was told to stop and the flag was not cleared yet. */
export function isPeerStopped(tabId: string): boolean {
  return stopped.has(tabId);
}

/** Why the tab was stopped (undefined when it is not stopped). */
export function peerStopReason(tabId: string): PeerStopReason | undefined {
  return stopped.get(tabId);
}

/** Clear the stop flag (a NEW turn starts on the tab). */
export function clearPeerStopped(tabId: string): void {
  stopped.delete(tabId);
}

/** Drop all stop flags (teardown / tests). */
export function resetPeerStopped(): void {
  stopped.clear();
}
