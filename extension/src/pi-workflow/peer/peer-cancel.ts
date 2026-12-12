/**
 * SA4E-445 — peer cancel signal.
 *
 * When the user cancels a worker tab, the abort settles the worker's turn but
 * the coordinator must know it was a USER CANCEL (not a crash/hang). The cancel
 * entry point marks the tab here; `dispatch.runTurn` reads the mark when the
 * turn settles and fails the task with a clear CANCELLED category.
 */
const cancelledAt = new Map<string, number>();

/** Mark a tab as user-cancelled (idempotent; timestamp kept). */
export function markPeerCancelled(tabId: string): void {
  if (!tabId) return;
  cancelledAt.set(tabId, Date.now());
}

/** True when the tab was marked user-cancelled and not yet consumed. */
export function isPeerCancelled(tabId: string): boolean {
  return cancelledAt.has(tabId);
}

/** Consume (clear) the cancel mark for a tab. */
export function clearPeerCancelled(tabId: string): void {
  cancelledAt.delete(tabId);
}

/** Drop all cancel marks (teardown / tests). */
export function resetPeerCancelled(): void {
  cancelledAt.clear();
}