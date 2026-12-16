/**
 * VectorDrain — the bounded drain of the `VECTOR_EMBEDDING` tasks —
 * SA4E-467 (TDD §11.2).
 *
 * OWNERSHIP (C-7): only the `VECTOR_EMBEDDING` rows are ever selected. The
 * claim query is TYPE-SCOPED on purpose — the type-agnostic `claimBatch` of
 * `PendingTaskRepositoryWrites` would also claim the `TAG_ENRICHMENT` /
 * `CODE_ENRICHMENT` rows owned by SA4E-468.
 *
 * The dead-letter classification is NOT re-implemented here: the decision is
 * delegated to `decideDeadLetter` and the write to `markDeadLettered`, both
 * owned by SA4E-468 (TDD §11.3.1, hotspot H-3).
 */

import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import { decideDeadLetter, markDeadLettered } from '../task-queue/dead-letter.js';
import { TaskStatus, type PendingTask } from '../task-queue/models.js';
import type { VectorDrainOptions, VectorDrainReport } from './models.js';

/** The task type this drain owns (TDD §11). */
export const VECTOR_EMBEDDING_TASK_TYPE = 'VECTOR_EMBEDDING';

/** The processor contract — the real handler is injected (TDD §5.4). */
export type VectorTaskProcessor = (task: PendingTask) => Promise<void>;

/** The dependencies of the drain runner. */
export interface VectorDrainDeps {
  readonly db: DatabaseAdapter;
  readonly logger: Logger;
  readonly processTask: VectorTaskProcessor;
}

/** The drain report accumulator (mutable while the loop runs). */
interface MutableReport {
  claimed: number;
  completed: number;
  failed: number;
  deadLettered: number;
  skipped: number;
  errors: Array<{ taskId: number; error: string }>;
}

export class VectorDrain {
  private readonly dialect: DialectHelper;
  /** The task ids already claimed in THIS run (a claimed task is never re-claimed). */
  private readonly claimedIds = new Set<number>();

  constructor(private readonly deps: VectorDrainDeps) {
    this.dialect = new DialectHelper(deps.db.getEngine());
  }

  /**
   * Run the bounded drain loop (TDD §11.2 D-1 … D-7).
   *
   * `dryRun` selects the tasks and reports them WITHOUT claiming, processing
   * or writing anything.
   */
  async run(options: VectorDrainOptions): Promise<VectorDrainReport> {
    const report: MutableReport = {
      claimed: 0, completed: 0, failed: 0, deadLettered: 0, skipped: 0, errors: [],
    };
    let remaining = Math.max(0, options.limit);
    const batchSize = Math.max(1, options.batchSize);
    const concurrency = Math.max(1, options.concurrency);

    while (remaining > 0) {
      const size = Math.min(batchSize, remaining);
      const candidates = (await this.selectCandidates(size))
        .filter((task) => !this.claimedIds.has(task.id));
      if (candidates.length === 0) break;

      if (options.dryRun) {
        // The dry-run marks the candidates as seen so the bounded loop does
        // not re-select (and re-count) the same rows.
        for (const task of candidates) this.claimedIds.add(task.id);
        report.skipped += candidates.length;
        report.claimed += candidates.length;
        remaining -= candidates.length;
        continue;
      }

      const claimed = await this.claim(candidates);
      report.claimed += claimed.length;
      remaining -= claimed.length;
      if (claimed.length === 0) continue;

      await this.runBatch(claimed, concurrency, report);
    }

    return {
      claimed: report.claimed,
      completed: report.completed,
      failed: report.failed,
      deadLettered: report.deadLettered,
      skipped: report.skipped,
      errors: report.errors,
    };
  }

  /** D-1 — the type-scoped candidate selection. */
  private async selectCandidates(limit: number): Promise<PendingTask[]> {
    return this.deps.db.allAsync<PendingTask>(
      `SELECT * FROM pending_tasks
        WHERE task_type = ? AND status = ?
        ORDER BY priority DESC, created_at ASC
        LIMIT ?`,
      [VECTOR_EMBEDDING_TASK_TYPE, TaskStatus.PENDING, limit],
    );
  }

  /** D-2 — the atomic claim (the same optimistic lock as `claimBatch`). */
  private async claim(candidates: PendingTask[]): Promise<PendingTask[]> {
    const claimed: PendingTask[] = [];
    for (const task of candidates) {
      const updated = await this.deps.db.runAsync(
        `UPDATE pending_tasks SET status = ?, started_at = ${this.dialect.now()}
          WHERE id = ? AND status = ? AND task_type = ?`,
        [TaskStatus.PROCESSING, task.id, TaskStatus.PENDING, VECTOR_EMBEDDING_TASK_TYPE],
      );
      if (updated.changes > 0) {
        this.claimedIds.add(task.id);
        claimed.push({ ...task, status: TaskStatus.PROCESSING });
      }
    }
    return claimed;
  }

  /** Process the claimed batch with a bounded concurrency. */
  private async runBatch(
    claimed: PendingTask[],
    concurrency: number,
    report: MutableReport,
  ): Promise<void> {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, claimed.length) }, async () => {
      while (cursor < claimed.length) {
        const task = claimed[cursor];
        cursor += 1;
        await this.processOne(task, report);
      }
    });
    await Promise.all(workers);
  }

  /** D-3 … D-6 — process one claimed task and apply the lifecycle. */
  private async processOne(task: PendingTask, report: MutableReport): Promise<void> {
    try {
      await this.deps.processTask(task);
      await this.deps.db.runAsync(
        `UPDATE pending_tasks SET status = ?, completed_at = ${this.dialect.now()} WHERE id = ?`,
        [TaskStatus.COMPLETED, task.id],
      );
      report.completed += 1;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const decision = decideDeadLetter(raw);
      if (decision.terminal) {
        // D-6 — the shared helper owns the dead-letter SQL (SA4E-468).
        await markDeadLettered(this.deps.db, task.id, decision.errorClass, raw);
        report.deadLettered += 1;
        report.errors.push({ taskId: task.id, error: raw });
        this.deps.logger.warn(
          { taskId: task.id, errorClass: decision.errorClass, reason: decision.reason,
            component: 'VectorDrain' },
          'VECTOR_EMBEDDING task dead-lettered',
        );
        return;
      }
      if (decision.action === 'requeue_after_fix') {
        // D-5 — `context_overflow` is NOT dead-lettered: the task stays alive.
        await this.deps.db.runAsync(
          `UPDATE pending_tasks SET status = ?, started_at = NULL, error = ?, retry_count = retry_count + 1
            WHERE id = ?`,
          [TaskStatus.FAILED, raw, task.id],
        );
        report.failed += 1;
        report.errors.push({ taskId: task.id, error: raw });
        this.deps.logger.info(
          { taskId: task.id, errorClass: decision.errorClass, component: 'VectorDrain' },
          'VECTOR_EMBEDDING task requeued after fix (not dead-lettered)',
        );
        return;
      }
      await this.deps.db.runAsync(
        `UPDATE pending_tasks SET status = ?, error = ?, retry_count = retry_count + 1,
                completed_at = ${this.dialect.now()}
          WHERE id = ?`,
        [TaskStatus.FAILED, raw, task.id],
      );
      report.failed += 1;
      report.errors.push({ taskId: task.id, error: raw });
      this.deps.logger.warn(
        { taskId: task.id, errorClass: decision.errorClass, component: 'VectorDrain' },
        'VECTOR_EMBEDDING task failed transiently',
      );
    }
  }
}
