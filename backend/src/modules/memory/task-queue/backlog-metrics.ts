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
import {
  buildScope, countByStatus, countByStatusAndType, readMetricColumns, type MetricScope,
} from './backlog-metrics-scope.js';
import {
  countDeadLettered, countDeferred, countDuplicateLive, countFailedByClass,
  countLiveWithoutHash, readOldestPendingAgeSec,
} from './backlog-metrics-counts.js';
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
  const queue = await readQueueMetrics(db, scope, await readMetricColumns(db));
  return {
    measuredAt: new Date().toISOString(),
    projectId: options.projectId ?? null,
    queue,
    thresholds: evaluateThresholds(queue),
  };
}
/** The queue part of the snapshot — every counter comes from the shared `backlog-metrics-counts`. */
async function readQueueMetrics(
  db: DatabaseAdapter, scope: MetricScope, columns: Set<string>,
): Promise<BacklogQueueMetrics> {
  const byStatusAndType = await countByStatusAndType(db, scope);
  const failed = await countFailedByClass(db, scope);
  const failedDeadLettered = await countDeadLettered(db, scope, columns);
  return {
    byStatus: await countByStatus(db, scope),
    byStatusAndType,
    pendingByType: byStatusAndType[TaskStatus.PENDING] ?? {},
    failedByErrorClass: failed.byClass,
    failedNonTerminal: failed.total - failedDeadLettered,
    failedDeadLettered,
    contextOverflow: failed.byClass.context_overflow ?? 0,
    duplicateLiveTasks: await countDuplicateLive(db, scope, columns),
    liveRowsWithoutHash: await countLiveWithoutHash(db, scope, columns),
    backlogDeferred: await countDeferred(db, scope, columns),
    oldestPendingAgeSec: await readOldestPendingAgeSec(db, scope),
  };
}
