/**
 * SA4E-445 — the ACTIVE watchdog slot of a worker tab.
 *
 * A worker tab runs ONE turn at a time (the registry's busy token serialises
 * the turns). A watchdog that outlives its turn is a STALE guard: it would
 * mark the tab stopped, abort the session host and kill the NEXT turn that
 * runs on the same tab (UAT 2026-11-28: the hung turn's guard fired 10 ms
 * after the next turn had already started on that tab — the new turn was
 * silenced by a timeout that belonged to the old one).
 *
 * The slot keeps the CURRENT guard per tab: claiming it disposes the
 * previous one, so exactly ONE guard can fire per tab and a stale guard
 * never fires at all.
 */

/** The lease of the guard that currently owns a tab. */
export interface WatchdogSlot {
  /** True while this lease still owns the tab. */
  isCurrent(): boolean;
  /** Dispose the lease (the guard stops polling; it can never fire). */
  dispose(): void;
}

/** The current lease per tab id. */
const current = new Map<string, WatchdogSlot>();

/** Claim the watchdog slot of a tab; the previous guard is disposed. */
export function claimWatchdogSlot(tabId: string): WatchdogSlot {
  current.get(tabId)?.dispose();
  let disposed = false;
  const slot: WatchdogSlot = {
    isCurrent: () => !disposed && current.get(tabId) === slot,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (current.get(tabId) === slot) current.delete(tabId);
    },
  };
  current.set(tabId, slot);
  return slot;
}

/** Drop every lease (teardown / tests). */
export function resetWatchdogSlots(): void {
  for (const slot of [...current.values()]) slot.dispose();
  current.clear();
}
