/**
 * PendingTaskRepository — the lifecycle transitions (SA4E-44 / SA4E-468).
 *
 * Extracted from `PendingTaskRepositoryWrites.ts` (the 200-line gate — BR-18).
 *
 * SA4E-468: the lifecycle writes clear / set the backoff gate
 * (`next_attempt_at`) and the dead-letter marker (`dead_lettered_at`).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { PendingTaskRepositoryClaims } from './PendingTaskRepositoryClaims.js';
import { markDeadLettered } from './dead-letter.js';

/** The lifecycle transitions of the repository. */
export class PendingTaskRepositoryWrites extends PendingTaskRepositoryClaims {
  constructor(db: DatabaseAdapter) { super(db); }

  async markCompleted(id: number): Promise<void> {
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?' , param: TaskStatus.COMPLETED },
      { column: 'completed_at', value: this.dialect.now() },
      { column: 'next_attempt_at', value: 'NULL' },
    ]);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, id]);
  }

  async markFailed(id: number, error: string): Promise<void> {
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.FAILED },
      { column: 'error', value: '?', param: error },
      { column: 'retry_count', value: 'retry_count + 1' },
      { column: 'completed_at', value: this.dialect.now() },
    ]);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, id]);
  }

  /**
   * Revive a task for an immediate retry — the row is being revived, so the
   * dead-letter marker and the backoff gate are cleared (TDD §7.2.2, §7.3.1).
   */
  async resetForRetry(id: number): Promise<void> {
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'error', value: 'NULL' },
      { column: 'dead_lettered_at', value: 'NULL' },
      { column: 'next_attempt_at', value: 'NULL' },
    ]);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, id]);
  }

  /**
   * Revive a task for a DEFERRED retry — the backoff gate is set, so the
   * claim query skips the row until `next_attempt_at` (TDD §7.2.2).
   */
  async deferForRetry(id: number, nextAttemptAt: string, errorClass?: string): Promise<void> {
    const entries = [
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'error', value: 'NULL' },
      { column: 'dead_lettered_at', value: 'NULL' },
      { column: 'next_attempt_at', value: '?', param: nextAttemptAt },
    ];
    if (errorClass) entries.push({ column: 'error_class', value: '?', param: errorClass });
    const { clause, params } = await this.buildSetClause(entries);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, id]);
  }

  /**
   * Dead-letter a task — the SHARED contract (TDD §7.3.2, hotspot H-3).
   * The status stays FAILED, the row is RETAINED, the marker is set.
   */
  async markTaskDeadLettered(id: number, errorClass: string, error: string): Promise<void> {
    await markDeadLettered(this.db, id, errorClass, error);
  }

  async recoverStaleTasks(staleThresholdMs: number): Promise<number> {
    const thresholdSec = Math.floor(staleThresholdMs / 1000);
    // SQLite uses datetime('now', '-N seconds'); PostgreSQL uses NOW() - INTERVAL 'N seconds'
    const engine = this.db.getEngine();
    const staleCondition = engine === 'sqlite'
      ? `started_at < datetime('now', '-' || ? || ' seconds')`
      : `started_at < NOW() - INTERVAL '1 second' * ?`;
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'next_attempt_at', value: 'NULL' },
    ]);
    const result = await this.db.runAsync(
      `UPDATE pending_tasks SET ${clause} WHERE status = ? AND ${staleCondition}`,
      [...params, TaskStatus.PROCESSING, thresholdSec],
    );
    return result.changes;
  }

  /**
   * Reset ALL PROCESSING tasks to PENDING unconditionally.
   * Called once at server startup to recover from previous crash/restart.
   * No time threshold — any PROCESSING task after restart is by definition stale.
   * SA4E-468: the backoff gate is cleared — a task that was PROCESSING when the
   * server died is re-queued immediately (TDD §7.2.2).
   */
  async resetAllProcessing(): Promise<number> {
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'next_attempt_at', value: 'NULL' },
    ]);
    const result = await this.db.runAsync(
      `UPDATE pending_tasks SET ${clause} WHERE status = ?`,
      [...params, TaskStatus.PROCESSING],
    );
    return result.changes;
  }
}
