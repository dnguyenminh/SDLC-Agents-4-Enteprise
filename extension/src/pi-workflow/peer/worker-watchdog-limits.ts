/**
 * SA4E-445 D4 / fix #7 — the watchdog BUDGETS (the idle clock + the
 * awaiting-children hand-over).
 *
 * (Split out of worker-watchdog.ts — one concern per file.)
 */
import { WORKER_WATCHDOG_MS } from './constants.js';
import { delegationBudgetMs } from './delegation-budget.js';

/** The watchdog budget (env `SDLC_WORKER_TIMEOUT_MS` overrides; 0 = disabled). */
export function workerWatchdogMs(): number {
  const raw = Number(process.env.SDLC_WORKER_TIMEOUT_MS ?? WORKER_WATCHDOG_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : WORKER_WATCHDOG_MS;
}

/**
 * SA4E-445 fix #7 — the budget of the AWAITING-CHILDREN watchdog.
 *
 * A coordinator that spawned children waits for them on purpose; the children
 * are collected when the DELEGATION WALL-CLOCK budget expires. The watchdog
 * MUST therefore be at least that budget (+ a minute for the hand-over):
 * with the plain worker watchdog (20 min) the coordinator was killed while
 * its workers were still running and the consolidated summary had nowhere
 * to land (the delegation budget is 30 min).
 */
export function awaitingChildrenWatchdogMs(): number {
  const budget = delegationBudgetMs();
  if (budget <= 0) return workerWatchdogMs();
  return Math.max(workerWatchdogMs(), budget + 60_000);
}
