/**
 * Backlog measurement — the read-only snapshot of one project — SA4E-468.
 *
 * Extracted from `backlog-drain.ts` (the 200-line gate — BR-18).
 *
 * Every query here is READ-ONLY: the measurement is shared by the PLAN, the
 * APPLY report and the §11.2 metrics, so the three can never disagree.
 * The queries are SCHEMA-AWARE (the `009-pending-task-backlog` columns only
 * exist after the migration; the legacy SQLite rebuild drops the marker).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { buildScope, countByStatusAndType, readMetricColumns } from './backlog-metrics-scope.js';
import {
  countDeadLettered, countDeferred, countDuplicateLive, countFailedByClass, countLiveWithoutHash,
} from './backlog-metrics-counts.js';

/** The measured state of one project. */
export interface BacklogMeasurement {
  /** The FAILED rows per error class. */
  failedByClass: Record<string, number>;
  /** The dead-lettered FAILED rows. */
  failedDeadLettered: number;
  /** The FAILED rows that are NOT dead-lettered. */
  failedNonTerminal: number;
  /** The PENDING rows per task type. */
  pendingByType: Record<string, number>;
  /** The PENDING rows whose backoff gate is still closed. */
  backlogDeferred: number;
  /** The live groups duplicated on `(entry_id, task_type, content_hash)`. */
  duplicateLiveTasks: number;
  /** The live rows WITHOUT a content hash (the dedupe index does not protect them). */
  liveRowsWithoutHash: number;
  /** The measurement timestamp (ISO 8601). */
  measuredAt: string;
}

/** Measure the backlog of one project — READ-ONLY, zero writes. */
export async function measureBacklog(
  db: DatabaseAdapter, projectScope: string, taskTypes: string[],
): Promise<BacklogMeasurement> {
  const columns = await readMetricColumns(db);
  const scope = buildScope(projectScope, taskTypes);
  const failed = await countFailedByClass(db, scope);
  const failedDeadLettered = await countDeadLettered(db, scope, columns);
  const byStatusAndType = await countByStatusAndType(db, scope);
  return {
    failedByClass: failed.byClass,
    failedDeadLettered,
    failedNonTerminal: failed.total - failedDeadLettered,
    pendingByType: byStatusAndType[TaskStatus.PENDING] ?? {},
    backlogDeferred: await countDeferred(db, scope, columns),
    duplicateLiveTasks: await countDuplicateLive(db, scope, columns),
    liveRowsWithoutHash: await countLiveWithoutHash(db, scope, columns),
    measuredAt: new Date().toISOString(),
  };
}
/** The task types of a run — the two types 468 owns. */
export function resolveTaskTypes(taskTypes: readonly string[] | undefined): string[] {
  if (!taskTypes || taskTypes.length === 0) return ['TAG_ENRICHMENT', 'CODE_ENRICHMENT'];
  return taskTypes.map((type) => String(type));
}
