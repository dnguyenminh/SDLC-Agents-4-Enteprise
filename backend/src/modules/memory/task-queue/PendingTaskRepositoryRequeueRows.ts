/**
 * PendingTaskRepository — the ROW-level mechanics of the re-queue — SA4E-468.
 *
 * Extracted from `PendingTaskRepositoryRequeue.ts` (the 200-line gate — BR-18).
 *
 * SA4E-468 FIX BATCH (after the UAT pilot of 2026-12-17):
 *   - R2 — the LIVE-DUPLICATE guard: a FAILED row is NOT re-queued when
 *     another LIVE row (PENDING/PROCESSING) already exists for the same
 *     `(entry_id, task_type)` — otherwise the worker enriches the same entry
 *     TWICE (2 LLM calls, 2 enrichments);
 *   - R3 — the re-queue CLEARS `completed_at` (a non-terminal row must never
 *     carry a terminal timestamp);
 *   - R4 — the re-queue WRITES `content_hash` (recipe A) so the partial
 *     unique index can protect the row; an unparsable payload keeps the
 *     empty hash (it stays outside the index) and is counted.
 *
 * The candidate window is CLASS-FILTERED in JS (the shared pure classifier
 * `decideDeadLetter`) — the `context_overflow` rows are left OUT of the
 * window while the knob is OFF, so a window is never blocked by them.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { PendingTaskRepositoryWrites } from './PendingTaskRepositoryWrites.js';
import { computeBackoff } from './backoff.js';
import { computeContentHashFromStored } from './content-hash.js';
import { decideDeadLetter } from './dead-letter.js';
import { isMissingColumnError } from './missing-column.js';
import pino from 'pino';

const rowsLogger = pino({ name: 'pending-task-requeue-rows' });

/** A candidate row of the re-queue. */
export interface FailedCandidate {
  id: number;
  error: string | null;
  retry_count: number;
  entry_id: number;
  task_type: string;
  payload: string | null;
}

/** The candidate window of one re-queue pass. */
export interface RequeueCandidateWindow {
  /** The FAILED rows read while scanning. */
  scanned: number;
  /** The rows of the window (the terminal + the re-queueable ones). */
  actionable: number;
  /** The `context_overflow` rows left OUT of the window (the knob is OFF). */
  skippedContextOverflow: number;
  /** The scan hit its bound — more rows may exist behind it. */
  scanTruncated: boolean;
  /** The class distribution of the window. */
  byClass: Record<string, number>;
}

/** The outcome of one row re-queue. */
export interface RequeueRowOutcome {
  /** The content hash written on the row ('' when it could not be computed). */
  contentHash: string;
  /** The hash could NOT be computed — the row stays outside the dedupe index. */
  unhashable: boolean;
}

/** The chunk size of the candidate scan. */
const SCAN_CHUNK = 500;

/** The options of the candidate window. */
export interface RequeueCandidateOptions {
  projectScope: string;
  limit: number;
  taskTypes?: readonly string[];
  allowContextOverflow: boolean;
}

/** The row-level mechanics of the re-queue. */
export class PendingTaskRepositoryRequeueRows extends PendingTaskRepositoryWrites {
  constructor(db: DatabaseAdapter) { super(db); }

  /**
   * The candidate window — READ-ONLY (the PLAN previews it with the SAME code
   * the APPLY uses, so the preview can never disagree with the run).
   */
  async selectRequeueCandidates(options: RequeueCandidateOptions): Promise<{
    candidates: FailedCandidate[];
    window: RequeueCandidateWindow;
  }> {
    const hasMarker = await this.hasColumn('dead_lettered_at');
    const markerClause = hasMarker ? 'AND dead_lettered_at IS NULL' : '';
    const typeClause = options.taskTypes && options.taskTypes.length > 0
      ? `AND task_type IN (${options.taskTypes.map(() => '?').join(', ')})` : '';
    const baseParams: unknown[] = [TaskStatus.FAILED, options.projectScope];
    if (typeClause && options.taskTypes) baseParams.push(...options.taskTypes);
    const candidates: FailedCandidate[] = [];
    const byClass: Record<string, number> = {};
    let scanned = 0;
    let skippedContextOverflow = 0;
    let lastId = 0;
    // The scan bound — a pass never reads the whole table.
    const scanCap = Math.max(options.limit * 50, 10_000);
    while (candidates.length < options.limit && scanned < scanCap) {
      const chunk = await this.db.allAsync<FailedCandidate>(
        `SELECT id, error, retry_count, entry_id, task_type, payload FROM pending_tasks
          WHERE status = ? AND project_id = ? ${markerClause} ${typeClause} AND id > ?
          ORDER BY id LIMIT ?`,
        [...baseParams, lastId, SCAN_CHUNK],
      );
      if (chunk.length === 0) break;
      scanned += chunk.length;
      lastId = chunk[chunk.length - 1].id;
      for (const candidate of chunk) {
        const decision = decideDeadLetter(candidate.error);
        if (decision.action === 'requeue_after_fix' && !options.allowContextOverflow) {
          skippedContextOverflow += 1;
          continue;
        }
        byClass[decision.errorClass] = (byClass[decision.errorClass] ?? 0) + 1;
        candidates.push(candidate);
        if (candidates.length >= options.limit) break;
      }
    }
    return {
      candidates,
      window: {
        scanned,
        actionable: candidates.length,
        skippedContextOverflow,
        scanTruncated: scanned >= scanCap && candidates.length < options.limit,
        byClass,
      },
    };
  }

  /** Is another LIVE row already queued for the same `(entry_id, task_type)`? */
  protected async hasLiveDuplicate(candidate: FailedCandidate): Promise<boolean> {
    const row = await this.db.getAsync<{ id: number }>(
      `SELECT id FROM pending_tasks
        WHERE entry_id = ? AND task_type = ? AND id <> ? AND status IN (?, ?) LIMIT 1`,
      [candidate.entry_id, candidate.task_type, candidate.id, TaskStatus.PENDING, TaskStatus.PROCESSING],
    );
    return Boolean(row?.id);
  }

  /** Re-queue a row — the backoff gate, the cleared terminal markers, the hash. */
  protected async requeueRow(
    candidate: FailedCandidate, errorClass: string, now: Date,
  ): Promise<RequeueRowOutcome> {
    // `context_overflow` gets NO backoff — it waits for the explicit re-queue
    // after the fix; retrying the same oversized prompt is pointless (TDD §7.2.2).
    const gate = errorClass === 'context_overflow'
      ? { column: 'next_attempt_at', value: 'NULL' }
      : { column: 'next_attempt_at', value: '?', param: computeBackoff(candidate.retry_count, {}, now).nextAttemptAt };
    const contentHash = computeContentHashFromStored(candidate.payload);
    const { clause, params } = await this.buildSetClause([
      { column: 'status', value: '?', param: TaskStatus.PENDING },
      { column: 'started_at', value: 'NULL' },
      { column: 'completed_at', value: 'NULL' },
      { column: 'error', value: 'NULL' },
      { column: 'retry_count', value: '0' },
      { column: 'dead_lettered_at', value: 'NULL' },
      gate,
      { column: 'error_class', value: '?', param: errorClass },
      { column: 'content_hash', value: '?', param: contentHash },
    ]);
    await this.db.runAsync(`UPDATE pending_tasks SET ${clause} WHERE id = ?`, [...params, candidate.id]);
    return { contentHash, unhashable: contentHash === '' };
  }

  /** Dead-letter a terminal row — the row is RETAINED, never deleted. */
  protected async deadLetterRow(candidate: FailedCandidate, errorClass: string): Promise<boolean> {
    try {
      await this.markTaskDeadLettered(candidate.id, errorClass, candidate.error ?? '');
      return true;
    } catch (err) {
      // Only a MISSING marker column is tolerated (SA4E-468 G6); any other
      // database error is logged and rethrown — the caller must not believe
      // the row was dead-lettered.
      if (!isMissingColumnError(err)) {
        rowsLogger.error({ err, taskId: candidate.id, errorClass }, '[requeue] dead-letter write failed');
        throw err;
      }
      // The marker column is missing: there is no dead-letter at all. The row
      // stays FAILED (it is NEVER re-queued — that is the defect being fixed).
      rowsLogger.warn({ taskId: candidate.id, errorClass }, '[requeue] dead-letter marker column missing — row stays FAILED');
      return false;
    }
  }
}
