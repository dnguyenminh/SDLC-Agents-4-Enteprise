/**
 * SA4E-445 fix #9 — the ABSOLUTE DEADLINE of a blocking delegation.
 *
 * The delegation budget was only checked BETWEEN rounds: inside ONE round the
 * blocking parallel spawn ran `pLimit(concurrency)` waves and every worker
 * waited up to `blockingSpawnTimeoutMs()` (10 min). With 8 scopes on a local
 * LLM (concurrency 2) one round alone could burn 4 x 10 min = 40 min — 10
 * minutes MORE than the whole 30-minute delegation budget.
 *
 * The fix: the blocking branch computes ONE absolute deadline
 * (`startedAt + delegationBudgetMs()`) and propagates it down:
 *   - the per-worker wait is capped to the deadline;
 *   - a worker whose slot starts AFTER the deadline is never spawned.
 *
 * A deadline expiry is NOT a worker death: the child that outlived the wait
 * stays ALIVE ('running') and is collected by the late collector.
 */
import { blockingSpawnTimeoutMs } from './constants.js';
import { getAgentRuns } from './agent-runs.js';

/** The reason reported for a worker that was never spawned (the budget is gone). */
export const DEADLINE_SKIP_REASON =
  'DELEGATION_BUDGET — the delegation budget expired before this worker started (no tab was created).';

/** The absolute deadline of the delegation (undefined = unlimited). */
export function delegationDeadlineAt(startedAt: number, budgetMs: number): number | undefined {
  if (budgetMs <= 0) return undefined;
  return startedAt + budgetMs;
}

/** True when the deadline has passed (an unlimited deadline never expires). */
export function deadlineExpired(deadlineAt: number | undefined): boolean {
  if (deadlineAt === undefined) return false;
  return Date.now() >= deadlineAt;
}

/** Milliseconds left until the deadline (0 when spent, Infinity when unlimited). */
export function remainingDeadlineMs(deadlineAt: number | undefined): number {
  if (deadlineAt === undefined) return Number.POSITIVE_INFINITY;
  const left = deadlineAt - Date.now();
  return left > 0 ? left : 0;
}

/**
 * The per-worker blocking wait, capped by the delegation deadline.
 *
 * `ownTimeoutMs` = the worker's own timeout (undefined/<=0 → the default
 * blocking-spawn timeout, where 0 means "wait forever"). `deadlineAt` = the
 * absolute deadline (undefined → unlimited). The result is NEVER longer than
 * the deadline; `undefined` means "wait forever" (no own timeout, no deadline).
 */
export function effectiveWorkerTimeoutMs(
  ownTimeoutMs: number | undefined,
  deadlineAt: number | undefined,
): number | undefined {
  const own = ownTimeoutMs && ownTimeoutMs > 0 ? ownTimeoutMs : blockingSpawnTimeoutMs();
  if (deadlineAt === undefined) return own > 0 ? own : undefined;
  const left = remainingDeadlineMs(deadlineAt);
  if (own <= 0) return Math.max(left, 1);
  return Math.max(Math.min(own, left), 1);
}

/**
 * Release the scope claim of a worker that was NOT spawned.
 *
 * The run is marked 'cancelled' — NEVER 'dead': a deadline expiry is not a
 * worker death and must not consume the death budget (the scope would be
 * abandoned instead of staying reviewable).
 */
export function releaseUnspawnedScope(runId: string): void {
  getAgentRuns().update(runId, { state: 'cancelled', endedAt: new Date().toISOString() });
}
