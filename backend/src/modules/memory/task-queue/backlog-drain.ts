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
 * The task EXECUTION is NOT duplicated here: the PENDING rows are claimed and
 * processed by the existing `TaskWorker` (the single dispatch path). This
 * runner manages the QUEUE — it dead-letters the terminal rows and re-queues
 * the recoverable ones.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { decideDeadLetter } from './dead-letter.js';
import { PendingTaskRepository } from './PendingTaskRepository.js';
import type { RetryAllFailedReport } from './PendingTaskRepositoryRequeue.js';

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
  failedByClass: Record<string, number>;
  failedDeadLettered: number;
  failedNonTerminal: number;
  pendingByType: Record<string, number>;
  backlogDeferred: number;
  measuredAt: string;
}

/** The PLAN — read-only, zero writes (TDD §11.4). */
export async function planBacklogDrain(
  db: DatabaseAdapter, options: BacklogDrainOptions,
): Promise<BacklogDrainReport> {
  const taskTypes = resolveTaskTypes(options.taskTypes);
  const report = await measureBacklog(db, options.projectScope, taskTypes);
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
  const report = await measureBacklog(db, options.projectScope, taskTypes);
  report.mode = 'APPLY';

  let processed = 0;
  let pass = 0;
  while (processed < totalLimit) {
    pass += 1;
    const bound = Math.min(batchSize, totalLimit - processed);
    const result: RetryAllFailedReport = await repo.retryAllFailedDetailed({
      projectScope: options.projectScope,
      limit: bound,
      taskTypes,
      allowContextOverflow: options.allowContextOverflow ?? false,
      now: options.now,
    });
    report.passes.push({
      pass,
      requeued: result.requeued,
      deadLettered: result.deadLettered,
      skippedTerminal: result.skippedTerminal,
      skippedContextOverflow: result.skippedContextOverflow,
      byClass: result.byClass,
    });
    report.requeued += result.requeued;
    report.deadLettered += result.deadLettered;
    report.skippedTerminal += result.skippedTerminal;
    report.skippedContextOverflow += result.skippedContextOverflow;
    processed += result.requeued + result.deadLettered;
    // No candidate any more ⇒ the backlog of this project is drained.
    if (result.requeued === 0 && result.deadLettered === 0) break;
  }
  const measured = await measureBacklog(db, options.projectScope, taskTypes);
  report.failedByClass = measured.failedByClass;
  report.failedDeadLettered = measured.failedDeadLettered;
  report.failedNonTerminal = measured.failedNonTerminal;
  report.pendingByType = measured.pendingByType;
  report.backlogDeferred = measured.backlogDeferred;
  report.measuredAt = measured.measuredAt;
  return report;
}

/** Measure the backlog of one project — the shared body of the plan + the report. */
async function measureBacklog(
  db: DatabaseAdapter, projectScope: string, taskTypes: string[],
): Promise<BacklogDrainReport> {
  const placeholders = taskTypes.map(() => '?').join(', ');
  const failed = await db.allAsync<{ error: string | null }>(
    `SELECT error FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders})`,
    [TaskStatus.FAILED, projectScope, ...taskTypes],
  );
  const failedByClass: Record<string, number> = {};
  for (const row of failed) {
    const cls = decideDeadLetter(row.error).errorClass;
    failedByClass[cls] = (failedByClass[cls] ?? 0) + 1;
  }
  const deadLettered = await countRows(
    db, `SELECT COUNT(*) AS cnt FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders}) AND dead_lettered_at IS NOT NULL`,
    [TaskStatus.FAILED, projectScope, ...taskTypes],
  );
  const pending = await db.allAsync<{ task_type: string; cnt: number }>(
    `SELECT task_type, COUNT(*) AS cnt FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders}) GROUP BY task_type`,
    [TaskStatus.PENDING, projectScope, ...taskTypes],
  );
  const pendingByType: Record<string, number> = {};
  for (const row of pending) pendingByType[row.task_type] = Number(row.cnt);
  const deferred = await countRows(
    db, `SELECT COUNT(*) AS cnt FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders})
        AND next_attempt_at IS NOT NULL AND next_attempt_at > ${db.getEngine() === 'sqlite' ? "datetime('now')" : 'NOW()'}`,
    [TaskStatus.PENDING, projectScope, ...taskTypes],
  );
  const nonTerminal = failed.length - deadLettered;
  return {
    mode: 'PLAN', projectScope, taskTypes, passes: [],
    requeued: 0, deadLettered: 0, skippedTerminal: 0, skippedContextOverflow: 0,
    failedByClass, failedDeadLettered: deadLettered, failedNonTerminal: nonTerminal,
    pendingByType, backlogDeferred: deferred, measuredAt: new Date().toISOString(),
  };
}

/** The number of rows of a COUNT query. */
async function countRows(db: DatabaseAdapter, sql: string, params: unknown[]): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(sql, params);
  return Number(row?.cnt ?? 0);
}

/** The task types of the run — the two types 468 owns. */
function resolveTaskTypes(taskTypes: readonly string[] | undefined): string[] {
  if (!taskTypes || taskTypes.length === 0) return [...BACKLOG_TASK_TYPES];
  return taskTypes.map((type) => String(type));
}
