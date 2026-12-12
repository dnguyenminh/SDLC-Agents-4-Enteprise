/**
 * SA4E-445 — the SEQUENTIAL background execution of async workers.
 *
 * Extracted from spawn-async-finalize.ts (fix #7) so every file stays inside
 * the 200-line budget. Worker N+1 is dispatched only after worker N reached a
 * terminal state (dependent sub-tasks, local LLMs that execute serially).
 */
import { NO_TIMEOUT } from './constants.js';
import { logger } from '../../logger.js';
import { registerChildren } from './worker-children.js';
import { remainingBudgetMs } from './delegation-budget.js';
import { finalizeAsyncWorkers } from './spawn-async-finalize.js';
import type { AsyncWorkerTask, PendingAsyncSend } from './spawn-async-types.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** Dispatch ONE sequential worker and wait for it (a failure must not stop the chain). */
async function dispatchSequentialWorker(
  callerTabId: string, bus: PeerBus, s: PendingAsyncSend,
  images: import('../session-host/types.js').TurnImage[] | undefined,
  waitMs: number,
): Promise<string | null> {
  let taskId = '';
  try {
    // SA4E-445 Z5/AA2: the claim-check POINTER travels with the task (the child
    // hydrates the FULL brief from the KB/disk before its first model call).
    const sendResult = await bus.send(callerTabId, s.tabId, s.wireMessage ?? s.brief, 'async', 'agent', images, undefined, undefined, {
      taskKbId: s.taskKbId,
      ...(s.localTaskPath ? { localTaskPath: s.localTaskPath } : {}),
      uiPreview: s.brief,
    });
    taskId = sendResult.taskId;
    await bus.deps.tasks.awaitTerminal(taskId, waitMs);
    return taskId;
  } catch (err) {
    // A failed sequential worker must not block the rest of the chain.
    logger.warn(`sequential worker ${s.role} failed: ${err instanceof Error ? err.message : String(err)}`);
    return taskId || null;
  }
}

/** The task row of one dispatched sequential worker. */
function toWorkerTask(s: PendingAsyncSend, taskId: string): AsyncWorkerTask {
  return {
    workerId: s.tabId, role: s.role, title: s.title, taskId,
    timeoutMs: s.timeoutMs, round: s.round, isVerifier: s.isVerifier, runId: s.runId,
  };
}

/** The wait time of one sequential worker (the worker timeout wins, the budget caps it). */
function sequentialWaitMs(s: PendingAsyncSend, budgetMs: number): number {
  const own = s.timeoutMs && s.timeoutMs > 0 ? s.timeoutMs : Number.POSITIVE_INFINITY;
  const wait = Math.min(own, budgetMs);
  return Number.isFinite(wait) ? Math.max(wait, 1) : NO_TIMEOUT;
}

/** Dispatch every pending worker one after the other (the chain never breaks). */
async function dispatchChain(
  callerTabId: string,
  bus: PeerBus,
  pending: PendingAsyncSend[],
  images: import('../session-host/types.js').TurnImage[] | undefined,
  budgetMs: number,
): Promise<AsyncWorkerTask[]> {
  const tasks: AsyncWorkerTask[] = [];
  for (const s of pending) {
    const taskId = await dispatchSequentialWorker(callerTabId, bus, s, images, sequentialWaitMs(s, budgetMs));
    if (!taskId) continue;
    tasks.push(toWorkerTask(s, taskId));
  }
  return tasks;
}

/**
 * SA4E-445 P3 — sequential background execution: worker N+1 is dispatched only
 * after worker N reached a terminal state. Evidence merge + the consolidated
 * summary are delegated to finalizeAsyncWorkers.
 */
export async function runSequentialAsync(
  callerTabId: string,
  bus: PeerBus,
  pending: PendingAsyncSend[],
  tabManager?: PeerTabManager,
  workspaceRoot = '',
  images?: import('../session-host/types.js').TurnImage[] | undefined,
  startedAt: number = Date.now(),
): Promise<void> {
  const tasks = await dispatchChain(callerTabId, bus, pending, images, remainingBudgetMs(startedAt));
  if (tasks.length === 0) return;
  const originalTaskId = bus.deps.tasks.runningTaskFor(callerTabId);
  registerChildren(callerTabId, originalTaskId, tasks.map((t) => t.taskId));
  await finalizeAsyncWorkers(callerTabId, bus, tasks, tabManager, workspaceRoot, [], startedAt);
}
