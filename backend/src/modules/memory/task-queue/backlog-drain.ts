/**
 * Backlog drain — the bounded, resumable runner — SA4E-468.
 *
 * TDD §8.2-§8.4 (AC-B.7, AC-B.8) + the SM charter (N7):
 *   - every batch is bounded (`RETRY_ALL_MAX_LIMIT` = 500 rows per call);
 *   - the project scope is REQUIRED — no cross-project mutation;
 *   - the runner is RESUMABLE: the state lives on the rows (a re-queued row
 *     is no longer FAILED, a dead-lettered row carries the marker), so a run
 *     that is interrupted continues where it stopped;
 *   - the runner is IDEMPOTENT: a second run over the same data re-queues
 *     nothing;
 *   - every pass reports its progress.
 *
 * SA4E-468 FIX BATCH (after the UAT pilot): the candidate window is
 * CLASS-FILTERED — the `context_overflow` rows stay OUT of the window while
 * the knob is OFF (otherwise they occupy the whole window and block the
 * transient rows behind them). The PLAN previews the window with the SAME
 * code the APPLY uses.
 *
 * The task EXECUTION is NOT duplicated here: the PENDING rows are claimed and
 * processed by the existing `TaskWorker` (the single dispatch path). This
 * runner manages the QUEUE — it dead-letters the terminal rows and re-queues
 * the recoverable ones.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { PendingTaskRepository } from './PendingTaskRepository.js';
import type { RetryAllFailedReport } from './PendingTaskRepositoryRequeue.js';
import type { RequeueCandidateWindow } from './PendingTaskRepositoryRequeueRows.js';
import { measureBacklog, resolveTaskTypes } from './backlog-measure.js';

/** The task types the drain owns — 467 owns `VECTOR_EMBEDDING` (TDD §8.1, C-7). */
export const BACKLOG_TASK_TYPES = ['TAG_ENRICHMENT', 'CODE_ENRICHMENT'] as const;

/** The options of a drain run. */
export interface BacklogDrainOptions {
  /** REQUIRED — the project scope of the mutation. */
  projectScope: string;
  /** The total bound of the run (default 500). */
  limit?: number;
  /** The bound of one pass (default 500 — `RETRY_ALL_MAX_LIMIT`). */
  batchSize?: number;
  /** The task types the drain owns (default: both of 468's types). */
  taskTypes?: readonly string[];
  /** Re-queue the `context_overflow` rows — only after the overflow fix. */
  allowContextOverflow?: boolean;
  /** The clock — injectable for a deterministic test. */
  now?: Date;
}

/** The progress of one pass. */
export interface BacklogDrainPass {
  pass: number;
  requeued: number;
  deadLettered: number;
  skippedTerminal: number;
  skippedContextOverflow: number;
  skippedDuplicateLive: number;
  skippedUnhashable: number;
  scanned: number;
  byClass: Record<string, number>;
}

/** The report of a drain run (the `BacklogDrainReport` of TDD §10.2). */
export interface BacklogDrainReport {
  mode: 'PLAN' | 'APPLY';
  projectScope: string;
  taskTypes: string[];
  passes: BacklogDrainPass[];
  requeued: number;
  deadLettered: number;
  skippedTerminal: number;
  skippedContextOverflow: number;
  skippedDuplicateLive: number;
  skippedUnhashable: number;
  failedByClass: Record<string, number>;
  failedDeadLettered: number;
  failedNonTerminal: number;
  pendingByType: Record<string, number>;
  backlogDeferred: number;
  duplicateLiveTasks: number;
  liveRowsWithoutHash: number;
  candidates: RequeueCandidateWindow;
  allowContextOverflow: boolean;
  measuredAt: string;
}

/** The PLAN — read-only, zero writes (TDD §11.4). */
export async function planBacklogDrain(
  db: DatabaseAdapter, options: BacklogDrainOptions,
): Promise<BacklogDrainReport> {
  const taskTypes = resolveTaskTypes(options.taskTypes);
  const report = await measureReport(db, options, taskTypes);
  report.mode = 'PLAN';
  return report;
}

/**
 * The APPLY — the bounded, resumable run.
 *
 * The passes stop when the bound is reached OR when a pass finds no candidate
 * any more (the backlog is drained for this project).
 */
export async function runBacklogDrain(
  db: DatabaseAdapter, options: BacklogDrainOptions,
): Promise<BacklogDrainReport> {
  const taskTypes = resolveTaskTypes(options.taskTypes);
  const totalLimit = Math.max(1, Math.trunc(options.limit ?? 500));
  const batchSize = Math.max(1, Math.trunc(options.batchSize ?? 500));
  const repo = new PendingTaskRepository(db);
  const report = await measureReport(db, options, taskTypes);
  report.mode = 'APPLY';
  await runPasses(repo, options, taskTypes, report);
  Object.assign(report, await measureBacklog(db, options.projectScope, taskTypes));
  return report;
}
/** The bounded passes: stop at the limit, or when a pass finds no candidate (the backlog is drained). */
async function runPasses(
  repo: PendingTaskRepository, options: BacklogDrainOptions, taskTypes: string[], report: BacklogDrainReport,
): Promise<void> {
  const totalLimit = Math.max(1, Math.trunc(options.limit ?? 500));
  const batchSize = Math.max(1, Math.trunc(options.batchSize ?? 500));
  let processed = 0;
  for (let pass = 1; processed < totalLimit; pass += 1) {
    const result: RetryAllFailedReport = await repo.retryAllFailedDetailed({
      projectScope: options.projectScope,
      limit: Math.min(batchSize, totalLimit - processed),
      taskTypes,
      allowContextOverflow: options.allowContextOverflow ?? false,
      now: options.now,
    });
    recordPass(report, pass, result);
    processed += result.requeued + result.deadLettered;
    if (result.requeued === 0 && result.deadLettered === 0) break;
  }
}
/** Append one pass to the report and add its counters to the run totals. */
function recordPass(report: BacklogDrainReport, pass: number, result: RetryAllFailedReport): void {
  const { requeued, deadLettered, skippedTerminal, skippedContextOverflow } = result;
  const { skippedDuplicateLive, skippedUnhashable, scanned, byClass } = result;
  report.passes.push({
    pass, requeued, deadLettered, skippedTerminal, skippedContextOverflow,
    skippedDuplicateLive, skippedUnhashable, scanned, byClass,
  });
  report.requeued += requeued;
  report.deadLettered += deadLettered;
  report.skippedTerminal += skippedTerminal;
  report.skippedContextOverflow += skippedContextOverflow;
  report.skippedDuplicateLive += skippedDuplicateLive;
  report.skippedUnhashable += skippedUnhashable;
}
/** The shared body of the PLAN + the APPLY report (the measurement + the window). */
async function measureReport(
  db: DatabaseAdapter, options: BacklogDrainOptions, taskTypes: string[],
): Promise<BacklogDrainReport> {
  const measured = await measureBacklog(db, options.projectScope, taskTypes);
  const allowContextOverflow = options.allowContextOverflow ?? false;
  const preview = await new PendingTaskRepository(db).selectRequeueCandidates({
    projectScope: options.projectScope,
    limit: Math.max(1, Math.trunc(options.limit ?? 500)),
    taskTypes,
    allowContextOverflow,
  });
  return {
    mode: 'PLAN',
    projectScope: options.projectScope,
    taskTypes,
    passes: [],
    requeued: 0, deadLettered: 0, skippedTerminal: 0,
    skippedContextOverflow: 0, skippedDuplicateLive: 0, skippedUnhashable: 0,
    ...measured,
    candidates: preview.window,
    allowContextOverflow,
  };
}
