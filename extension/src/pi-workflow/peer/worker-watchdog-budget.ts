/**
 * SA4E-445 fix #9 (gap d) — the WORK BUDGET of one worker turn.
 *
 * The budget is a host-enforced wall-clock ceiling: it fires even when the
 * worker is BUSY (UAT 2026-11-27: the security reviewer read 81 files and
 * ran 3h39' on ONE scope). The worker gets a finalization grace so it can
 * still write its report before the turn is cut.
 *
 * (Split out of worker-watchdog-race.ts — one concern per file.)
 */
import { budgetDurationLabel } from './worker-budget-format.js';
import type { PeerRegistryEntry } from './types.js';

/** The grace the worker gets to FINALIZE its report after the budget expired. */
export function finalizationGraceMs(workMs: number): number {
  return Math.min(2 * 60_000, Math.max(100, Math.round(workMs * 0.25)));
}

/** The hard ceiling of ONE worker turn (the work budget + the finalization grace). */
export function totalBudgetMs(workMs: number): number {
  return workMs <= 0 ? 0 : workMs + finalizationGraceMs(workMs);
}

/** The error of an exhausted work budget (the idle message stays untouched). */
export function budgetExceededError(peer: PeerRegistryEntry, workMs: number): Error {
  return new Error(
    `WORKER_BUDGET_EXCEEDED: worker ${peer.tabId} exceeded its ${budgetDurationLabel(workMs)} work budget`,
  );
}
