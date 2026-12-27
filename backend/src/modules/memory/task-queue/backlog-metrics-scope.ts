/**
 * Backlog metrics — the shared query scope — SA4E-468.
 *
 * Extracted from `backlog-metrics.ts` (the 200-line gate — BR-18).
 *
 * Every helper here is READ-ONLY and SCHEMA-AWARE: the `009-pending-task-backlog`
 * columns only exist after the migration, so the metric works BEFORE and AFTER
 * it (the pre-migration dedupe key is `(entry_id, task_type)`).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { TaskStatus } from './models.js';
import pino from 'pino';

const probeLogger = pino({ name: 'backlog-metrics-scope' });

/** The WHERE clause + the params of a scope. */
export interface MetricScope {
  where: string;
  params: unknown[];
}

/** The columns of `pending_tasks` in the live schema. */
export async function readMetricColumns(db: DatabaseAdapter): Promise<Set<string>> {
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

/** The WHERE clause + the params of the scope. */
export function buildScope(
  projectId: string | null, taskTypes: string[],
): MetricScope {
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
export async function countByStatus(
  db: DatabaseAdapter, scope: MetricScope,
): Promise<Record<string, number>> {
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
export async function countByStatusAndType(
  db: DatabaseAdapter, scope: MetricScope,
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
export async function countMetricRows(
  db: DatabaseAdapter, sql: string, params: unknown[],
): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(sql, params);
  return Number(row?.cnt ?? 0);
}

/** The current-timestamp expression of the engine. */
export function nowExpression(db: DatabaseAdapter): string {
  return db.getEngine() === 'sqlite' ? "datetime('now')" : 'NOW()';
}

/** The age (in seconds) of a `created_at` timestamp — engine specific. */
export function ageExpression(db: DatabaseAdapter): string {
  if (db.getEngine() === 'sqlite') return "(julianday('now') - julianday(created_at)) * 86400";
  return 'EXTRACT(EPOCH FROM (NOW() - created_at))';
}
