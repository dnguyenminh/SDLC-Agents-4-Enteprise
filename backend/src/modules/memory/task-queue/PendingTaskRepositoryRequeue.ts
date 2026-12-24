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
 *     estimator fix is deployed AND the operator opened the knob
 *     (`KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` — SA4E-468 fix batch R1).
 *
 * The classification is computed from the raw `error` text (the source of
 * truth) with the SHARED pure function `decideDeadLetter` (T+0, hotspot H-3).
 *
 * SA4E-468 FIX BATCH (after the UAT pilot): the row-level mechanics live in
 * `PendingTaskRepositoryRequeueRows` (R2 live-duplicate guard, R3
 * `completed_at`, R4 `content_hash`); this class owns the ORCHESTRATION.
 */
import { PendingTaskRepositoryRequeueRows } from './PendingTaskRepositoryRequeueRows.js';
import type { FailedCandidate, RequeueCandidateWindow } from './PendingTaskRepositoryRequeueRows.js';
import { decideDeadLetter } from './dead-letter.js';

export type { FailedCandidate, RequeueCandidateWindow } from './PendingTaskRepositoryRequeueRows.js';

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
  /** The `context_overflow` rows left FAILED (the knob is OFF / the fix is not deployed). */
  skippedContextOverflow: number;
  /** The rows that were already dead-lettered (never touched). */
  skippedDeadLettered: number;
  /** R2 — the rows NOT re-queued because a live row already exists for the same entry. */
  skippedDuplicateLive: number;
  /** R4 — the re-queued rows WITHOUT a content hash (the payload does not parse). */
  skippedUnhashable: number;
  /** The FAILED rows read while scanning for the candidates. */
  scanned: number;
  /** The candidate window of the call. */
  window: RequeueCandidateWindow;
  /** The re-queued rows per error class. */
  byClass: Record<string, number>;
}

/** The class-aware re-queue. */
export class PendingTaskRepositoryRequeue extends PendingTaskRepositoryRequeueRows {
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
    const now = options.now ?? new Date();
    const report = emptyRetryReport();
    const selection = await this.selectRequeueCandidates({
      projectScope: options.projectScope,
      limit: clampRetryLimit(options.limit),
      taskTypes: options.taskTypes,
      allowContextOverflow: options.allowContextOverflow ?? false,
    });
    report.window = selection.window;
    report.scanned = selection.window.scanned;
    report.skippedContextOverflow = selection.window.skippedContextOverflow;
    for (const candidate of selection.candidates) await this.applyCandidate(candidate, report, now);
    return report;
  }
  /** Dead-letter, skip or re-queue ONE failed row and count it in the report. */
  private async applyCandidate(
    candidate: FailedCandidate, report: RetryAllFailedReport, now: Date,
  ): Promise<void> {
    const decision = decideDeadLetter(candidate.error);
    report.byClass[decision.errorClass] = (report.byClass[decision.errorClass] ?? 0) + 1;
    if (decision.action === 'dead_letter') {
      const deadLettered = await this.deadLetterRow(candidate, decision.errorClass);
      if (deadLettered) report.deadLettered += 1;
      else report.skippedTerminal += 1;
      return;
    }
    // R2 — a LIVE row for the same (entry_id, task_type) already exists ⇒
    // SKIP (the worker would enrich the same entry twice). It is a data
    // condition, NOT a system error.
    if (await this.hasLiveDuplicate(candidate)) {
      report.skippedDuplicateLive += 1;
      return;
    }
    const outcome = await this.requeueRow(candidate, decision.errorClass, now);
    report.requeued += 1;
    if (outcome.unhashable) report.skippedUnhashable += 1;
  }
}
/** A zeroed retry report. */
function emptyRetryReport(): RetryAllFailedReport {
  return {
    requeued: 0, deadLettered: 0, skippedTerminal: 0,
    skippedContextOverflow: 0, skippedDeadLettered: 0,
    skippedDuplicateLive: 0, skippedUnhashable: 0, scanned: 0,
    window: { scanned: 0, actionable: 0, skippedContextOverflow: 0, scanTruncated: false, byClass: {} },
    byClass: {},
  };
}
/** The row limit of one retry: a finite integer in [1, RETRY_ALL_MAX_LIMIT] (default = max). */
function clampRetryLimit(limit: number | undefined): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit) ? Math.trunc(limit) : RETRY_ALL_MAX_LIMIT;
  return Math.min(Math.max(raw, 1), RETRY_ALL_MAX_LIMIT);
}
