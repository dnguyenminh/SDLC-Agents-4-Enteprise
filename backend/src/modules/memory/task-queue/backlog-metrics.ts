/**
 * Backlog metrics — the point-in-time snapshot of the queue — SA4E-468.
 *
 * TDD §11.2 (AC-B.12) + §8.5 (the thresholds). The CLI (`kb:backlog:metrics`)
 * and the HTTP endpoint consume THIS module, so the two can never disagree.
 *
 * The classification is computed ON READ from the raw `error` text (the
 * source of truth) — the 15,372 pre-existing rows have `error_class = NULL`
 * and the numbers must be correct immediately (TDD §11.4).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { decideDeadLetter } from './dead-letter.js';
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
  const columns = await readColumns(db);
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
    ? await countRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks WHERE status = ? AND dead_lettered_at IS NOT NULL ${scope.where}`,
      [TaskStatus.FAILED, ...scope.params])
    : 0;
  // The dedupe key is `(entry_id, task_type, content_hash)` — before the 009
  // migration the hash does not exist, so the pre-migration key is used.
  const dedupeKey = columns.has('content_hash')
    ? 'entry_id, task_type, content_hash'
    : 'entry_id, task_type';
  const duplicateLiveTasks = await countRows(db,
    `SELECT COUNT(*) AS cnt FROM (
       SELECT ${dedupeKey} FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') ${scope.where}
        GROUP BY ${dedupeKey} HAVING COUNT(*) > 1) d`,
    scope.params);
  const backlogDeferred = columns.has('next_attempt_at')
    ? await countRows(db,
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

/** The columns of `pending_tasks` in the live schema (the metric is schema-aware). */
async function readColumns(db: DatabaseAdapter): Promise<Set<string>> {
  try {
    const rows = await db.allAsync<{ name: string }>(
      db.getEngine() === 'sqlite'
        ? `PRAGMA table_info('pending_tasks')`
        : `SELECT column_name AS name FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name = 'pending_tasks'`,
    );
    return new Set(rows.map((row) => row.name));
  } catch {
    return new Set();
  }
}

/** The WHERE clause + the params of the scope. */
function buildScope(
  projectId: string | null, taskTypes: string[],
): { where: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (projectId) { parts.push('AND project_id = ?'); params.push(projectId); }
  if (taskTypes.length > 0) {
    parts.push(`AND task_type IN (${taskTypes.map(() => '?').join(', ')})`);
    params.push(...taskTypes);
  }
  return { where: parts.length > 0 ? parts.join(' ') : '', params };
}

/** The count per status. */
async function countByStatus(db: DatabaseAdapter, scope: { where: string; params: unknown[] }): Promise<Record<string, number>> {
  const rows = await db.allAsync<{ status: string; cnt: number }>(
    `SELECT status, COUNT(*) AS cnt FROM pending_tasks WHERE 1 = 1 ${scope.where} GROUP BY status`,
    scope.params,
  );
  const out: Record<string, number> = {};
  for (const status of Object.values(TaskStatus)) out[status] = 0;
  for (const row of rows) out[row.status] = Number(row.cnt);
  return out;
}

/** The count per (status, task_type). */
async function countByStatusAndType(
  db: DatabaseAdapter, scope: { where: string; params: unknown[] },
): Promise<Record<string, Record<string, number>>> {
  const rows = await db.allAsync<{ status: string; task_type: string; cnt: number }>(
    `SELECT status, task_type, COUNT(*) AS cnt FROM pending_tasks WHERE 1 = 1 ${scope.where}
      GROUP BY status, task_type`,
    scope.params,
  );
  const out: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    out[row.status] = out[row.status] ?? {};
    out[row.status][row.task_type] = Number(row.cnt);
  }
  return out;
}

/** The number of rows of a COUNT query. */
async function countRows(db: DatabaseAdapter, sql: string, params: unknown[]): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(sql, params);
  return Number(row?.cnt ?? 0);
}

/** The current-timestamp expression of the engine. */
function nowExpression(db: DatabaseAdapter): string {
  return db.getEngine() === 'sqlite' ? "datetime('now')" : 'NOW()';
}

/** The age (in seconds) of a `created_at` timestamp — engine specific. */
function ageExpression(db: DatabaseAdapter): string {
  if (db.getEngine() === 'sqlite') return "(julianday('now') - julianday(created_at)) * 86400";
  return 'EXTRACT(EPOCH FROM (NOW() - created_at))';
}
