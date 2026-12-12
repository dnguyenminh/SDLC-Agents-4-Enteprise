/**
 * SA4E-445 — the ASYNC worker finalizer: wait for the workers, merge their
 * findings, then hand the summary to the report module.
 *
 * Extracted from spawn-async.ts (fix #7) to keep every file inside the
 * 200-line budget.
 *
 * SA4E-445 fix #7: the wait is bounded by the DELEGATION WALL-CLOCK BUDGET and
 * a worker that outlives it is STILL RUNNING (not failed) — its tab stays
 * alive, its scope stays owned, its result is collected in the background.
 *
 * SA4E-445 PHẦN 16 — the settle step moved to spawn-async-settle.ts (this
 * file was at 204 lines — the size gate allows 200).
 */
import { NO_TIMEOUT } from './constants.js';
import { collectExpiredWorker } from './expired-worker-collector.js';
import { processAsyncResults, type SettledTask } from './spawn-async-settle.js';
import { remainingBudgetMs } from './delegation-budget.js';
import { deliverSummary } from './spawn-async-report.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';
import type { AsyncWorkerTask, SkippedAsyncWorker } from './spawn-async-types.js';

/** The wait time of one worker (the worker timeout wins, the budget caps it). */
function waitMsFor(t: AsyncWorkerTask, budgetMs: number): number {
  const own = t.timeoutMs && t.timeoutMs > 0 ? t.timeoutMs : Number.POSITIVE_INFINITY;
  const wait = Math.min(own, budgetMs);
  return Number.isFinite(wait) ? Math.max(wait, 1) : NO_TIMEOUT;
}

/** Hand a still-running worker to the background collector (never lost). */
function handToCollector(t: AsyncWorkerTask, ctx: {
  bus: PeerBus; callerTabId: string; workspaceRoot: string; tabManager?: PeerTabManager;
}): void {
  if (!t.taskId || !t.workerId || t.workerId === 'skipped') return;
  void collectExpiredWorker({
    bus: ctx.bus, callerTabId: ctx.callerTabId, workspaceRoot: ctx.workspaceRoot,
    workerTabId: t.workerId, taskId: t.taskId, role: t.role, title: t.title,
    hints: { round: t.round, isVerifier: t.isVerifier === true },
    headless: false, tabManager: ctx.tabManager, runId: t.runId,
  });
}

/** SA4E-445 — wait for async workers, merge evidence, then message the parent. */
export async function finalizeAsyncWorkers(
  callerTabId: string, bus: PeerBus, tasks: AsyncWorkerTask[],
  tabManager: PeerTabManager | undefined, workspaceRoot: string,
  skipped: SkippedAsyncWorker[] = [], startedAt: number = Date.now(),
): Promise<void> {
  if (tasks.length === 0) return;
  const budgetMs = remainingBudgetMs(startedAt);
  const results = await Promise.allSettled(
    tasks.map((t) => bus.deps.tasks.awaitTerminal(t.taskId, waitMsFor(t, budgetMs)))
  ) as SettledTask[];
  const outcome = await processAsyncResults(callerTabId, workspaceRoot, tasks, results, bus);
  // SA4E-445 fix #7: a worker refused by the scope ownership is NOT a failure.
  for (const s of skipped) outcome.lines.push(`- ${s.role} (${s.title}): SKIPPED — ${s.reason}`);
  for (const t of outcome.running) {
    handToCollector(t, { bus, callerTabId, workspaceRoot, tabManager });
  }
  await deliverSummary(callerTabId, bus, tasks, tabManager, workspaceRoot, outcome.ok, outcome.lines, outcome.running);
}
