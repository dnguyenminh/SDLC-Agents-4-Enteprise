/**
 * SA4E-445 fix #7 — wall-clock + work budgets.
 *
 * "Review one project with dozens of agents for hours" is not acceptable. The
 * delegation therefore has HARD ceilings:
 *
 *   - DELEGATION_TOTAL_BUDGET_MS — the whole multi-round delegation must
 *     finish inside this budget. When it expires, no new round is started and
 *     the unfinished scopes are reported as GAP (partial results are kept).
 *   - WORKER_FILE_BUDGET / WORKER_TIME_BUDGET_MIN — what ONE worker may
 *     consume. UAT 2026-11-27: the security reviewer read 81 files and ran
 *     3h39′ on one scope.
 */
import { WORKER_FILE_BUDGET, WORKER_TIME_BUDGET_MIN, workerBudgetLimits } from './worker-budget.js';
import { DELEGATION_TOTAL_BUDGET_MS } from './constants.js';

export { DELEGATION_TOTAL_BUDGET_MS };

/** Effective delegation budget (env `SDLC_DELEGATION_BUDGET_MS` overrides; 0 = unlimited). */
export function delegationBudgetMs(): number {
  const raw = Number(process.env.SDLC_DELEGATION_BUDGET_MS ?? DELEGATION_TOTAL_BUDGET_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DELEGATION_TOTAL_BUDGET_MS;
}

/** Milliseconds left in the delegation budget (0 when exhausted). */
export function remainingBudgetMs(startedAt: number, budgetMs: number = delegationBudgetMs()): number {
  if (budgetMs <= 0) return Number.POSITIVE_INFINITY;
  const left = startedAt + budgetMs - Date.now();
  return left > 0 ? left : 0;
}

/** True when the delegation budget is exhausted (0 budget = never). */
export function budgetExpired(startedAt: number, budgetMs: number = delegationBudgetMs()): boolean {
  if (budgetMs <= 0) return false;
  return Date.now() - startedAt >= budgetMs;
}

/**
 * Prompt fragment that bounds a single worker's work.
 *
 * SA4E-445 Z1: the file ceiling MUST be the ceiling the HOST enforces
 * (`workerBudgetLimits(nCtx).maxFiles`) — on a 16K window that is 10 files,
 * not the hard-coded 25. The old prompt told the worker "25 files" while the
 * host stopped it at 10 (contradiction measured on the real transcript).
 *
 * @param nCtx - The worker context window (undefined → the default ceiling)
 */
export function workerBudgetLines(nCtx?: number): string {
  const maxFiles = workerBudgetLimits(nCtx).maxFiles || WORKER_FILE_BUDGET;
  return (
    `WORK BUDGET: inspect at most ${WORKER_TIME_BUDGET_MIN} minutes and ${maxFiles} files; ` +
    'stop reading and REPORT what you verified — a partial verified report beats a complete unverified one.'
  );
}
