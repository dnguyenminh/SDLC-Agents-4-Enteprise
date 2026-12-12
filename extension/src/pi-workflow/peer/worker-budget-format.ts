/**
 * SA4E-445 fix #9 — the shared FORMATTING of the worker budgets.
 *
 * Two modules need the same duration label: the work loop (the visible note
 * appended to the report when a budget stops the worker) and the watchdog (the
 * WORKER_BUDGET_EXCEEDED message). One formatter keeps the two identical.
 */

/** A human-readable duration label ("20-minute", "45-second"). */
export function budgetDurationLabel(ms: number): string {
  if (ms >= 60_000 && ms % 60_000 === 0) return `${ms / 60_000}-minute`;
  if (ms >= 1000 && ms % 1000 === 0) return `${ms / 1000}-second`;
  return `${Math.round(ms)}-millisecond`;
}
