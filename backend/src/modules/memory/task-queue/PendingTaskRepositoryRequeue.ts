/**
 * PendingTaskRepository — the class-aware re-queue — SA4E-468.
 *
 * TDD §6.5 + §4.4: the eligible set is no longer "everything except
 * `budget_error:%` / `llm_auth:%`" — it is driven by the ERROR CLASS:
 *
 *   - `terminal` (symbol_not_found / entry_not_found / invalid_payload /
 *     invalid_json / invalid_utf8 / auth / budget) ⇒ DEAD-LETTER, never
 *     re-queued (SM Q-2: "dead-letter, KHÔNG xoá");
 *   - `transient` (network / provider_5xx / timeout / rate_limit / unknown)
 *     ⇒ re-queued WITH a backoff (`next_attempt_at`);
 *   - `context_overflow` ⇒ `requeue_after_fix` — re-queued only AFTER the
 *     estimator fix is deployed (TDD §8.2 step 1).
 *
 * The classification is computed from the raw `error` text (the source of
 * truth) with the SHARED pure function `decideDeadLetter` (T+0, hotspot H-3).
 */
import { TaskStatus } from './models.js';
import { PendingTaskRepositoryWrites } from './PendingTaskRepositoryWrites.js';
import { decideDeadLetter } from './dead-letter.js';
import { computeBackoff } from './backoff.js';

/** SA4E-338 S1 (D-SEC-02): bulk retry is bounded to 500 rows per call. */
export const RETRY_ALL_MAX_LIMIT = 500;

/** The options of the re-queue. */
export interface RetryAllFailedOptions {
  /** REQUIRED — no cross-project bulk mutation (the JWT project scope). */
  projectScope: string;
  /** The bound of one call (default/max 500). */
  limit?: number;
  /** Re-queue the `context_overflow` rows — only after the estimator fix. */
  allowContextOverflow?: boolean;
  /**
   * The explicit task-type scope (TDD §8.1, C-7).
   * The drain runners NEVER use a type-agnostic query — 468 owns
   * `TAG_ENRICHMENT` + `CODE_ENRICHMENT`, 467 owns `VECTOR_EMBEDDING`.
   */
  taskTypes?: readonly string[];
  /** The clock — injectable for a deterministic test. */
  now?: Date;
}

/** The measured outcome of one re-queue call. */
export interface RetryAllFailedReport {
  /** The rows re-queued to PENDING. */
  requeued: number;
  /** The rows dead-lettered (terminal). */
  deadLettered: number;
  /** The terminal rows that could NOT be dead-lettered (the marker column is missing). */
  skippedTerminal: number;
  /** The `context_overflow` rows left FAILED (the estimator fix is not deployed). */
  skippedContextOverflow: number;
  /** The rows that were already dead-lettered (never touched). */
  skippedDeadLettered: number;
  /** The re-queued rows per error class. */
  byClass: Record<string, number>;
}

/** A candidate row of the re-queue. */
interface FailedCandidate {
  id: number;
  error: string | null;
  retry_count: number;
}

/** The class-aware re-queue. */
export class PendingTaskRepositoryRequeue extends PendingTaskRepositoryWrites {
  /**
   * Reset the FAILED tasks of one project to PENDING — bounded + scoped +
   * class-aware (TDD §6.5).
   *
   * The public contract is unchanged: it returns the number of re-queued rows.
   * @returns resetCount — the number of rows re-queued.
   */
  async retryAllFailed(options: RetryAllFailedOptions): Promise<number> {
    return (await this.retryAllFailedDetailed(options)).requeued;
  }

  /** The re-queue WITH the full report — the CLI needs the per-class counts. */
  async retryAllFailedDetailed(options: RetryAllFailedOptions): Promise<RetryAllFailedReport> {
    if (!options?.projectScope) {
      throw new Error('retryAllFailed: projectScope is required (D-SEC-02/D-SEC-03)');
    }
    const raw = typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.trunc(options.limit) : RETRY_ALL_MAX_LIMIT;
    const limit = Math.min(Math.max(raw, 1), RETRY_ALL_MAX_LIMIT);
    const now = options.now ?? new Date();
    const report: RetryAllFailedReport = {
      requeued: 0, deadLettered: 0, skippedTerminal: 0,
      skippedContextOverflow: 0, skippedDeadLettered: 0, byClass: {},
    };

    const candidates = await this.selectFailedCandidates(options.projectScope, limit, options.taskTypes);
    for (const candidate of candidates) {
      const decision = decideDeadLetter(candidate.error);
      report.byClass[decision.errorClass] = (report.byClass[decision.errorClass] ?? 0) + 1;
      if (decision.action === 'dead_letter') {
        const deadLettered = await this.deadLetterCandidate(candidate, decision.errorClass);
        if (deadLettered) report.deadLettered += 1;
        else report.skippedTerminal += 1;
        continue;
      }
      if (decision.action === 'requeue_after_fix' && !options.allowContextOverflow) {
        report.skippedContextOverflow += 1;
        continue;
      }
      await this.requeueCandidate(candidate, decision.errorClass, now);
      report.requeued += 1;
    }
    return report;
  }

  /** The candidate rows — the FAILED, not dead-lettered rows of one project. */
  private async selectFailedCandidates(
    projectScope: string, limit: number, taskTypes?: readonly string[],
  ): Promise<FailedCandidate[]> {
    const hasMarker = await this.hasColumn('dead_lettered_at');
    const markerClause = hasMarker ? 'AND dead_lettered_at IS NULL' : '';
    const typeClause = taskTypes && taskTypes.length > 0
      ? `AND task_type IN (${taskTypes.map(() => '?').join(', ')})` : '';
    const params: unknown[] = [TaskStatus.FAILED, projectScope];
    if (typeClause && taskTypes) params.push(...taskTypes);
    params.push(limit);
    return this.db.allAsync<FailedCandidate>(
      `SELECT id, error, retry_count FROM pending_tasks
        WHERE status = ? AND project_id = ? ${markerClause} ${typeClause}
        ORDER BY id LIMIT ?`,
      params,
    );
  }

  /** Dead-letter a terminal row — the row is RETAINED, never deleted. */
  private async deadLetterCandidate(candidate: FailedCandidate, errorClass: string): Promise<boolean> {
    try {
      await this.markTaskDeadLettered(candidate.id, errorClass, candidate.error ?? '');
      return true;
    } catch {
      // The marker column is missing ⇒ there is no dead-letter at all. The row
      // stays FAILED (it is NEVER re-queued — that is the defect being fixed).
      return false;
    }
  }

  /** Re-queue a row — with the backoff gate for the transient classes. */
  private async requeueCandidate(
    candidate: FailedCandidate, errorClass: string, now: Date,
  ): Promise<void> {
    // `context_overflow` gets NO backoff — it waits for the explicit re-queue
    // after the fix; retrying the same oversized prompt is pointless (TDD §7.2.2).
    const gate = errorClass === 'context_overflow'
      ? { column: 'next_attempt_at', value: 'NULL' }
      : { column: 'next_attempt_at', value: '?', param: computeBackoff(candidate.retry_count, {}, now).nextAttemptAt };
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'error', value: 'NULL' },
      { column: 'retry_count', value: '0' },
      { column: 'dead_lettered_at', value: 'NULL' },
      gate,
      { column: 'error_class', value: '?', param: errorClass },
    ]);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, candidate.id]);
  }
}
