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
import { decideDeadLetter } from './dead-letter.js';
import pino from 'pino';

const probeLogger = pino({ name: 'backlog-measure' });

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
  const columns = await readColumns(db);
  const placeholders = taskTypes.map(() => '?').join(', ');
  const scopeParams = [projectScope, ...taskTypes];
  const failed = await db.allAsync<{ error: string | null }>(
    `SELECT error FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders})`,
    [TaskStatus.FAILED, ...scopeParams],
  );
  const failedByClass: Record<string, number> = {};
  for (const row of failed) {
    const cls = decideDeadLetter(row.error).errorClass;
    failedByClass[cls] = (failedByClass[cls] ?? 0) + 1;
  }
  const deadLettered = columns.has('dead_lettered_at')
    ? await countRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks
        WHERE status = ? AND project_id = ? AND task_type IN (${placeholders})
          AND dead_lettered_at IS NOT NULL`,
      [TaskStatus.FAILED, ...scopeParams])
    : 0;
  const pending = await db.allAsync<{ task_type: string; cnt: number }>(
    `SELECT task_type, COUNT(*) AS cnt FROM pending_tasks
      WHERE status = ? AND project_id = ? AND task_type IN (${placeholders}) GROUP BY task_type`,
    [TaskStatus.PENDING, ...scopeParams],
  );
  const pendingByType: Record<string, number> = {};
  for (const row of pending) pendingByType[row.task_type] = Number(row.cnt);
  const deferred = columns.has('next_attempt_at')
    ? await countRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks
        WHERE status = ? AND project_id = ? AND task_type IN (${placeholders})
          AND next_attempt_at IS NOT NULL AND next_attempt_at > ${nowExpression(db)}`,
      [TaskStatus.PENDING, ...scopeParams])
    : 0;
  const dedupeKey = columns.has('content_hash')
    ? 'entry_id, task_type, content_hash'
    : 'entry_id, task_type';
  const duplicateLiveTasks = await countRows(db,
    `SELECT COUNT(*) AS cnt FROM (
       SELECT ${dedupeKey} FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') AND project_id = ? AND task_type IN (${placeholders})
        GROUP BY ${dedupeKey} HAVING COUNT(*) > 1) d`,
    scopeParams);
  const liveRowsWithoutHash = columns.has('content_hash')
    ? await countRows(db,
      `SELECT COUNT(*) AS cnt FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') AND project_id = ? AND task_type IN (${placeholders})
          AND (content_hash IS NULL OR content_hash = '')`,
      scopeParams)
    : 0;
  return {
    failedByClass,
    failedDeadLettered: deadLettered,
    failedNonTerminal: failed.length - deadLettered,
    pendingByType,
    backlogDeferred: deferred,
    duplicateLiveTasks,
    liveRowsWithoutHash,
    measuredAt: new Date().toISOString(),
  };
}

/** The task types of a run — the two types 468 owns. */
export function resolveTaskTypes(taskTypes: readonly string[] | undefined): string[] {
  if (!taskTypes || taskTypes.length === 0) return ['TAG_ENRICHMENT', 'CODE_ENRICHMENT'];
  return taskTypes.map((type) => String(type));
}

/** The columns of `pending_tasks` in the live schema. */
async function readColumns(db: DatabaseAdapter): Promise<Set<string>> {
  try {
    const rows = await db.allAsync<{ name: string }>(
      db.getEngine() === 'sqlite'
        ? `PRAGMA table_info('pending_tasks')`
        : `SELECT column_name AS name FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name = 'pending_tasks'`,
    );
    return new Set(rows.map((row) => row.name));
  } catch (err) {
    // A failed probe must NOT look like 'no column exists' (SA4E-468 G6).
    probeLogger.error({ err }, '[backlog] the pending_tasks column probe failed');
    throw err;
  }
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
