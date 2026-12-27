/**
 * Backlog metrics — the shared READ-ONLY counters — SA4E-468.
 *
 * ONE implementation behind both the §11.2 snapshot (`backlog-metrics.ts`)
 * and the drain measurement (`backlog-measure.ts`): the two can never
 * disagree. Every counter is SCHEMA-AWARE (the 009 columns only exist after
 * the migration) and takes the scope built by `buildScope`.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import { decideDeadLetter } from './dead-letter.js';
import {
  ageExpression, countMetricRows, nowExpression, type MetricScope,
} from './backlog-metrics-scope.js';
/** The FAILED rows per error class (computed on read from the raw error text) + their total. */
export async function countFailedByClass(
  db: DatabaseAdapter, scope: MetricScope,
): Promise<{ byClass: Record<string, number>; total: number }> {
  const rows = await db.allAsync<{ error: string | null }>(
    `SELECT error FROM pending_tasks WHERE status = ? ${scope.where}`, [TaskStatus.FAILED, ...scope.params],
  );
  const byClass: Record<string, number> = {};
  for (const row of rows) {
    const cls = decideDeadLetter(row.error).errorClass;
    byClass[cls] = (byClass[cls] ?? 0) + 1;
  }
  return { byClass, total: rows.length };
}
/** The dead-lettered FAILED rows (0 before the 009 marker column exists). */
export function countDeadLettered(db: DatabaseAdapter, scope: MetricScope, columns: Set<string>): Promise<number> {
  if (!columns.has('dead_lettered_at')) return Promise.resolve(0);
  return countMetricRows(db,
    `SELECT COUNT(*) AS cnt FROM pending_tasks WHERE status = ? AND dead_lettered_at IS NOT NULL ${scope.where}`,
    [TaskStatus.FAILED, ...scope.params]);
}
/** The PENDING rows whose backoff gate (next_attempt_at) is still closed. */
export function countDeferred(db: DatabaseAdapter, scope: MetricScope, columns: Set<string>): Promise<number> {
  if (!columns.has('next_attempt_at')) return Promise.resolve(0);
  return countMetricRows(db,
    `SELECT COUNT(*) AS cnt FROM pending_tasks WHERE status = ? AND next_attempt_at IS NOT NULL
         AND next_attempt_at > ${nowExpression(db)} ${scope.where}`,
    [TaskStatus.PENDING, ...scope.params]);
}
/**
 * The live groups duplicated on the dedupe key. The key is
 * `(entry_id, task_type, content_hash)` — before the 009 migration the hash
 * does not exist, so the pre-migration key is used.
 */
export function countDuplicateLive(db: DatabaseAdapter, scope: MetricScope, columns: Set<string>): Promise<number> {
  const dedupeKey = columns.has('content_hash') ? 'entry_id, task_type, content_hash' : 'entry_id, task_type';
  return countMetricRows(db,
    `SELECT COUNT(*) AS cnt FROM (
       SELECT ${dedupeKey} FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') ${scope.where}
        GROUP BY ${dedupeKey} HAVING COUNT(*) > 1) d`,
    scope.params);
}
/** R5 — the live rows the dedupe index cannot protect (an empty hash is excluded from the partial unique index). */
export function countLiveWithoutHash(db: DatabaseAdapter, scope: MetricScope, columns: Set<string>): Promise<number> {
  if (!columns.has('content_hash')) return Promise.resolve(0);
  return countMetricRows(db,
    `SELECT COUNT(*) AS cnt FROM pending_tasks
        WHERE status IN ('PENDING', 'PROCESSING') ${scope.where}
          AND (content_hash IS NULL OR content_hash = '')`,
    scope.params);
}
/** The age (seconds, rounded, never negative) of the oldest PENDING row. */
export async function readOldestPendingAgeSec(db: DatabaseAdapter, scope: MetricScope): Promise<number> {
  const oldest = await db.getAsync<{ age: number }>(
    `SELECT COALESCE(MAX(${ageExpression(db)}), 0) AS age
       FROM pending_tasks WHERE status = ? ${scope.where}`,
    [TaskStatus.PENDING, ...scope.params],
  );
  return Math.max(0, Math.round(Number(oldest?.age ?? 0)));
}
