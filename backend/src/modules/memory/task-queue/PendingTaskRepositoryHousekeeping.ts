/**
 * PendingTaskRepository — the housekeeping paths — SA4E-468.
 *
 * TDD §6.3: the two pre-existing deletion paths stay untouched — they are
 * admin-gated and project-scoped at the route level.
 *
 * SA4E-468 (N5): `reconcileOrphans` MUST NOT delete a dead-lettered row.
 * The latent delete (a FAILED `CODE_ENRICHMENT` task whose `entry_id` no
 * longer exists) would have removed the 292 terminal rows that the
 * dead-letter contract retains for inspection (SM Q-2: "dead-letter, KHÔNG
 * xoá"). The exclusion is fail-closed: without the marker column the deletion
 * is refused entirely — we can not prove a row is not dead-lettered.
 */
import { TaskStatus } from './models.js';
import { PendingTaskRepositoryRequeue } from './PendingTaskRepositoryRequeue.js';

/** The housekeeping paths of the repository. */
export class PendingTaskRepositoryHousekeeping extends PendingTaskRepositoryRequeue {
  /**
   * SA4E-165: Reconcile orphan tasks whose entry_id no longer exists.
   * DELETES them entirely — they can never succeed and should not inflate failed counts.
   * Handles both KB tasks (knowledge_entries) and CODE_ENRICHMENT tasks (symbols),
   * including COMPLETED rows for dead entries (no functional value — they made
   * pending_tasks grow unbounded between restarts).
   *
   * SA4E-468: a DEAD-LETTERED row is NEVER deleted — the marker excludes it
   * from both statements. Without the marker column the whole reconciliation
   * is refused (fail closed) instead of risking the deletion of a retained row.
   */
  async reconcileOrphans(): Promise<number> {
    if (!(await this.hasColumn('dead_lettered_at'))) {
      console.warn('[PendingTaskRepository] reconcileOrphans refused: pending_tasks.dead_lettered_at is missing');
      return 0;
    }
    const notDeadLettered = 'AND dead_lettered_at IS NULL';
    // KB tasks: entry_id references knowledge_entries
    const kbResult = await this.db.runAsync(
      `DELETE FROM pending_tasks
       WHERE status IN (?, ?, ?, ?)
         AND task_type NOT IN ('CODE_ENRICHMENT')
         ${notDeadLettered}
         AND entry_id NOT IN (SELECT id FROM knowledge_entries)`,
      [TaskStatus.PENDING, TaskStatus.PROCESSING, TaskStatus.FAILED, TaskStatus.COMPLETED],
    );
    // CODE_ENRICHMENT tasks: entry_id references symbols table
    const codeResult = await this.db.runAsync(
      `DELETE FROM pending_tasks
       WHERE status IN (?, ?, ?, ?)
         AND task_type = 'CODE_ENRICHMENT'
         ${notDeadLettered}
         AND entry_id NOT IN (SELECT id FROM symbols)`,
      [TaskStatus.PENDING, TaskStatus.PROCESSING, TaskStatus.FAILED, TaskStatus.COMPLETED],
    );
    return kbResult.changes + codeResult.changes;
  }

  /**
   * Bound table growth: delete COMPLETED tasks, keeping only the most recent
   * one per (entry_id, task_type). Historical completed rows have no functional
   * value and otherwise accumulate unbounded across re-index/re-enrich runs.
   * @returns number of rows deleted
   */
  async purgeSupersededCompleted(): Promise<number> {
    const result = await this.db.runAsync(
      `DELETE FROM pending_tasks
       WHERE status = ?
         AND id NOT IN (
           SELECT MAX(id) FROM pending_tasks
           WHERE status = ?
           GROUP BY entry_id, task_type
         )`,
      [TaskStatus.COMPLETED, TaskStatus.COMPLETED],
    );
    return result.changes;
  }
}
