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

/**
 * The turn EPOCH of each tab: bumped every time a NEW turn starts.
 *
 * LIVE EVIDENCE (2026-12-24, worker `5a39e444`): the watchdog cut turn #1 at
 * 08:40:17 (WORKER_BUDGET_EXCEEDED) and raised the stop flag; 49 s later the
 * coordinator dispatched turn #2, whose start CLEARED the tab flag. The cut
 * turn #1 was still inside its work loop (compacting), saw `shouldStop() ===
 * false` and ran 50 more minutes with no task owning it — the tab stayed
 * "Working" forever. A turn now stops when the flag is up OR its epoch is stale.
 */
const epochs = new Map<string, number>();
/** Clear the stop flag (a NEW turn starts on the tab) and open a new epoch. */
export function clearPeerStopped(tabId: string): void {
  stopped.delete(tabId);
  epochs.set(tabId, (epochs.get(tabId) ?? 0) + 1);
}
/** The current turn epoch of a tab (0 before the first turn). */
export function peerTurnEpoch(tabId: string): number {
  return epochs.get(tabId) ?? 0;
}
/**
 * The stop check of ONE turn: true when the tab was stopped or a newer turn
 * started on it (`epoch` is the value read when this turn began).
 */
export function isPeerTurnStopped(tabId: string, epoch: number): boolean {
  return stopped.has(tabId) || peerTurnEpoch(tabId) !== epoch;
}
/** Drop all stop flags and epochs (teardown / tests). */
export function resetPeerStopped(): void {
  stopped.clear();
  epochs.clear();
}