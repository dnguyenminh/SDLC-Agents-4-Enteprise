/**
 * SA4E-454 P0 — the worker-tab CLOSE policy (a pure decision, zero deps).
 *
 * Its own module so it is unit-testable WITHOUT importing the spawn machinery
 * (bus / registry / tab manager), which the existing tests mock.
 */

/**
 * Is a finished worker's tab auto-closed? ONLY a headless (hidden) tab is.
 *
 * A VISIBLE worker KEEPS its tab even when it errored, because it is RECALLABLE:
 * its AgentSession + already-read files survive, so the next round messages the
 * SAME tab (reuse context) instead of spawning fresh. The old
 * `headless || sendResult.error` closed a visible 429'd worker and destroyed the
 * recall (live session `01a28efb`: every recall died with `recall failed`).
 *
 * @param waitExpired - the blocking wait expired (the child LIVES — a late
 *   collector owns it; the tab must stay open for the collector).
 * @param headless - the worker tab is hidden.
 */
export function shouldCloseWorkerTab(waitExpired: boolean, headless: boolean): boolean {
  return !waitExpired && headless;
}