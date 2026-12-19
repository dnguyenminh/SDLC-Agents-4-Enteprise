/**
 * SA4E-445 fix #7 — settle the workers that outlived the blocking wait.
 *
 * UAT 2026-11-27: the blocking spawn waits 10 minutes. A real review worker
 * needs 20–45 minutes, so the wait expired and the round-advance treated the
 * ALIVE worker as a failure → the same scope was spawned again (twice), and
 * three workers reviewed e2e/src in parallel for 36 minutes.
 *
 * The correct flow:
 *   1. the blocking wait expires → the worker is ALIVE ('running');
 *   2. the coordinator WAITS for it inside the delegation budget;
 *   3. when it settles → its findings are stored and the round advances with
 *      a VERIFIER (not a retry);
 *   4. when the budget expires first → the scope is reported as unfinished and
 *      a background collector keeps the late result — NEVER a second worker.
 */
import { logger } from '../../logger.js';
import { NO_TIMEOUT } from './constants.js';
import { getAgentRuns } from './agent-runs.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { verifiedFindingsCount } from './verified-findings-store.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';
import type { ParallelWorkerResult, SendResult } from './types.js';
import { remainingBudgetMs } from './delegation-budget.js';
import { storeWorkerFindings } from './worker-findings-store.js';
import { collectExpiredWorker } from './expired-worker-collector.js';
import { recordWorkerFiles } from './agent-run-files.js';
import { finishWorkerRun, killWorkerRun } from './agent-run-claim.js';

/** Everything the settle step needs. */
export interface SettleContext {
  bus: PeerBus;
  callerTabId: string;
  workspaceRoot: string;
  round: number;
  /** Epoch ms when the delegation started (wall-clock budget). */
  startedAt: number;
  tabManager?: PeerTabManager;
}

/** Map a settled task onto a worker result. */
function toResult(res: ParallelWorkerResult, settled: SendResult): ParallelWorkerResult {
  if (settled.state === 'completed') {
    return { ...res, status: 'fulfilled', output: settled.reply ?? '', error: undefined };
  }
  if (settled.state === 'failed' || settled.state === 'cancelled') {
    return { ...res, status: 'rejected', output: '', error: settled.error?.message ?? settled.state };
  }
  return res; // still running — the budget expired, not the worker
}

/** Store the findings of a worker that settled after the blocking wait. */
async function storeLateFindings(res: ParallelWorkerResult, ctx: SettleContext): Promise<void> {
  // SA4E-445 fix #7: the files the worker really read feed the retry brief.
  recordWorkerFiles(res.runId, res.workerId, ctx.workspaceRoot, res.output);
  if (!res.output) return;
  try {
    const run = getAgentRuns().get(res.runId ?? '');
    // SA4E-445 Z5: the index row carries the claim-check pointers + the Z3
    // counter, and the envelope is emitted for the UI hydration plane.
    const entry = await storeWorkerFindings(
      ctx.callerTabId,
      ctx.workspaceRoot,
      {
        round: ctx.round,
        isVerifier: res.isVerifier === true,
        taskKbId: run?.taskKbId ?? null,
        verifiedCount: verifiedFindingsCount(ctx.callerTabId, ctx.workspaceRoot, res.workerId),
      },
      res.role,
      res.title ?? res.role,
      res.output,
      res.workerId,
    );
    await emitReplyEnvelope({
      bus: ctx.bus, parentTabId: ctx.callerTabId, workerTabId: res.workerId,
      taskId: res.taskId ?? '', runId: res.runId ?? '', status: 'completed', entry,
      workspaceRoot: ctx.workspaceRoot, text: res.output,
    });
  } catch (err) {
    logger.warn('[DelegationSettle] could not store the late findings', { role: res.role, error: String(err) });
  }
}

/** Hand the still-running worker to the background collector (never lost). */
function handToCollector(res: ParallelWorkerResult, ctx: SettleContext): void {
  if (!res.taskId || !res.workerId || res.workerId === 'skipped') return;
  void collectExpiredWorker({
    bus: ctx.bus,
    callerTabId: ctx.callerTabId,
    workspaceRoot: ctx.workspaceRoot,
    workerTabId: res.workerId,
    taskId: res.taskId,
    role: res.role,
    title: res.title ?? res.role,
    hints: { round: ctx.round, isVerifier: res.isVerifier === true },
    headless: false,
    tabManager: ctx.tabManager,
    // SA4E-445 fix #7: the late collector closes the agent run when the reply
    // lands (the scope must not stay owned forever).
    runId: res.runId,
  });
}

/** Close the run of a settled worker: finished frees the scope, dead releases it. */
function closeSettledRun(res: ParallelWorkerResult, mapped: ParallelWorkerResult, ctx: SettleContext): void {
  if (mapped.status === 'fulfilled') {
    // SA4E-445 U1: the run reached a terminal state with a report — the scope
    // is free again. Without this the run stayed `running/alive` for hours.
    finishWorkerRun(res.runId);
    return;
  }
  if (mapped.status !== 'rejected') return;
  // SA4E-445 U1: a dead worker must RELEASE its scope, otherwise no retry
  // (and no later review of that scope) can ever claim it again.
  recordWorkerFiles(res.runId, res.workerId, ctx.workspaceRoot);
  killWorkerRun(res.runId, mapped.error);
}

/** Await ONE still-running worker inside the remaining budget. */
export async function settleRunningWorker(
  res: ParallelWorkerResult,
  ctx: SettleContext,
): Promise<ParallelWorkerResult> {
  const left = remainingBudgetMs(ctx.startedAt);
  if (left <= 0 || !res.taskId) {
    // SA4E-445: no task to await → release the run so the scope is not locked.
    if (!res.taskId) killWorkerRun(res.runId, 'no task id to await');
    handToCollector(res, ctx);
    return res;
  }
  // SA4E-454: an unlimited budget (0) answers POSITIVE_INFINITY — normalize to
  // NO_TIMEOUT (0) so awaitTerminal NEVER receives a non-finite ms (setTimeout
  // 32-bit overflow would turn Infinity into a 1ms timeout).
  const waitMs = Number.isFinite(left) ? left : NO_TIMEOUT;
  let mapped: ParallelWorkerResult = res;
  try {
    const settled = await ctx.bus.deps.tasks.awaitTerminal(res.taskId, waitMs);
    mapped = toResult(res, settled);
    if (mapped.status === 'fulfilled') await storeLateFindings(mapped, ctx);
    else if (mapped.status === 'running') handToCollector(res, ctx);
    return mapped;
  } catch (err) {
    // SA4E-445 V7: a settle failure must NOT crash Promise.all — return a
    // rejected result so the other workers in the round still complete.
    mapped = { ...res, status: 'rejected', output: '', error: err instanceof Error ? err.message : String(err) };
    return mapped;
  } finally {
    // SA4E-445 V7: ALWAYS close the run (even on error) so the scope is freed.
    try { closeSettledRun(res, mapped, ctx); } catch { /* never throw from finally */ }
  }
}

/**
 * Await every still-running worker of a round (bounded by the budget).
 *
 * SA4E-445 U1: the workers are awaited in PARALLEL. The sequential loop let
 * the first worker's task expire from the bounded store while a later one was
 * still being awaited (UAT 2026-11-28: `54446319` finished at 15:22:05Z, was
 * deleted at 15:23:05Z, and the loop only asked for it at 15:25:16Z →
 * PEER_008, report lost).
 */
export async function settleRunningWorkers(
  results: readonly ParallelWorkerResult[],
  ctx: SettleContext,
): Promise<ParallelWorkerResult[]> {
  return Promise.all(
    results.map((res) => (res.status === 'running' ? settleRunningWorker(res, ctx) : Promise.resolve(res))),
  );
}
