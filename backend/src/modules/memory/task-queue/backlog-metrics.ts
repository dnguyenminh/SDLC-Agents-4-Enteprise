/**
 * Backlog metrics — the point-in-time snapshot of the queue — SA4E-468.
 *
 * TDD §11.2 (AC-B.12) + §8.5 (the thresholds). The CLI (`kb:backlog:metrics`)
 * and the HTTP endpoint consume THIS module, so the two can never disagree.
 *
 * The classification is computed ON READ from the raw `error` text (the
 * source of truth) — the 15,372 pre-existing rows have `error_class = NULL`
 * and the numbers must be correct immediately (TDD §11.4).
 *
 * SA4E-468 fix batch (R5): the snapshot also reports `liveRowsWithoutHash` —
 * the live rows the dedupe index CANNOT protect (their `content_hash` is '').
 * Together with `duplicateLiveTasks` it explains WHY a live duplicate exists.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { decideDeadLetter } from './dead-letter.js';
import {
  ageExpression, buildScope, countByStatus, countByStatusAndType,
  countMetricRows, nowExpression, readMetricColumns,
} from './backlog-metrics-scope.js';
import {
  evaluateThresholds,
  type BacklogThresholds,
} from './backlog-metrics-thresholds.js';

export {
  BACKLOG_THRESHOLDS, evaluateThresholds,
} from './backlog-metrics-thresholds.js';
export type { BacklogThresholds } from './backlog-metrics-thresholds.js';

/** The options of a snapshot. */
export interface BacklogMetricsOptions {
  /** The project scope — `null` ⇒ every project. */
  projectId?: string | null;
  /** The task types the snapshot covers (default: the two types 468 owns). */
  taskTypes?: readonly string[];
}

/** The queue part of the §11.2 metric set. */
export interface BacklogQueueMetrics {
  byStatus: Record<string, number>;
  byStatusAndType: Record<string, Record<string, number>>;
  pendingByType: Record<string, number>;
  failedByErrorClass: Record<string, number>;
  failedNonTerminal: number;
  failedDeadLettered: number;
  contextOverflow: number;
  duplicateLiveTasks: number;
  liveRowsWithoutHash: number;
  backlogDeferred: number;
  oldestPendingAgeSec: number;
}

/** The full snapshot. */
export interface BacklogMetricsSnapshot {
  measuredAt: string;
  projectId: string | null;
  queue: BacklogQueueMetrics;
  thresholds: BacklogThresholds;
}

/** Collect the snapshot — READ-ONLY, zero writes. */
export async function collectBacklogMetrics(
  db: DatabaseAdapter, options: BacklogMetricsOptions = {},
): Promise<BacklogMetricsSnapshot> {
  const taskTypes = options.taskTypes && options.taskTypes.length > 0
    ? [...options.taskTypes] : ['TAG_ENRICHMENT', 'CODE_ENRICHMENT'];
  const scope = buildScope(options.projectId ?? null, taskTypes);
  const columns = await readMetricColumns(db);
  const byStatus = await countByStatus(db, scope);
  const byStatusAndType = await countByStatusAndType(db, scope);
  const pendingByType = byStatusAndType[TaskStatus.PENDING] ?? {};
  const failedRows = await db.allAsync<{ error: string | null }>(
    `SELECT error FROM pending_tasks WHERE status = ? ${scope.where}`, [TaskStatus.FAILED, ...scope.params],
  );
  const failedByErrorClass: Record<string, number> = {};
  for (const row of failedRows) {
    const cls = decideDeadLetter(row.error).errorClass;
    failedByErrorClass[cls] = (failedByErrorClass[cls] ?? 0) + 1;
  }
  const failedDeadLettered = columns.has('dead_lettered_at')
    ? await countMetricRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks WHERE status = ? AND dead_lettered_at IS NOT NULL ${scope.where}`,
      [TaskStatus.FAILED, ...scope.params])
    : 0;
  // The dedupe key is `(entry_id, task_type, content_hash)` — before the 009
  // migration the hash does not exist, so the pre-migration key is used.
  const dedupeKey = columns.has('content_hash')
    ? 'entry_id, task_type, content_hash'
    : 'entry_id, task_type';
  const duplicateLiveTasks = await countMetricRows(db,
    `SELECT COUNT(*) AS cnt FROM (
       SELECT ${dedupeKey} FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') ${scope.where}
        GROUP BY ${dedupeKey} HAVING COUNT(*) > 1) d`,
    scope.params);
  // R5 — the live rows the dedupe index cannot protect (an empty hash is
  // excluded from the partial unique index).
  const liveRowsWithoutHash = columns.has('content_hash')
    ? await countMetricRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') ${scope.where}
          AND (content_hash IS NULL OR content_hash = '')`,
      scope.params)
    : 0;
  const backlogDeferred = columns.has('next_attempt_at')
    ? await countMetricRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks WHERE status = ? AND next_attempt_at IS NOT NULL
         AND next_attempt_at > ${nowExpression(db)} ${scope.where}`,
      [TaskStatus.PENDING, ...scope.params])
    : 0;
  const oldest = await db.getAsync<{ age: number }>(
    `SELECT COALESCE(MAX(${ageExpression(db)}), 0) AS age
       FROM pending_tasks WHERE status = ? ${scope.where}`,
    [TaskStatus.PENDING, ...scope.params],
  );
  const queue: BacklogQueueMetrics = {
    byStatus, byStatusAndType, pendingByType, failedByErrorClass,
    failedNonTerminal: failedRows.length - failedDeadLettered,
    failedDeadLettered,
    contextOverflow: failedByErrorClass.context_overflow ?? 0,
    duplicateLiveTasks,
    liveRowsWithoutHash,
    backlogDeferred,
    oldestPendingAgeSec: Math.max(0, Math.round(Number(oldest?.age ?? 0))),
  };
  return {
    measuredAt: new Date().toISOString(),
    projectId: options.projectId ?? null,
    queue,
    thresholds: evaluateThresholds(queue),
  };
}
