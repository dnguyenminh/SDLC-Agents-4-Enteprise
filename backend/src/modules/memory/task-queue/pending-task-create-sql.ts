/**
 * The SQL of PendingTaskRepository.create — SA4E-468 (TDD §7.1.4).
 *
 * The dedupe key is `(entry_id, task_type, content_hash)` when the column
 * exists (a pre-009 schema falls back to `(entry_id, task_type)`).
 */
import type { CreateTaskInput } from './models.js';
import { TaskStatus } from './models.js';
/** A parameterised statement. */
export interface SqlStatement { sql: string; params: unknown[] }
/** The live-duplicate probe of a create (PENDING / PROCESSING rows only). */
export function buildDedupeQuery(input: CreateTaskInput, hasHash: boolean, contentHash: string): SqlStatement {
  const live = [TaskStatus.PENDING, TaskStatus.PROCESSING];
  if (hasHash) {
    return {
      sql: `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ? AND content_hash = ?
           AND status IN (?, ?) LIMIT 1`,
      params: [input.entry_id, input.task_type, contentHash, ...live],
    };
  }
  return {
    sql: `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ?
           AND status IN (?, ?) LIMIT 1`,
    params: [input.entry_id, input.task_type, ...live],
  };
}
/** The INSERT of a new PENDING task; `nowSql` is the dialect's current-timestamp expression. */
export function buildInsertStatement(
  input: CreateTaskInput, hasHash: boolean, contentHash: string, nowSql: string,
): SqlStatement {
  const columns = hasHash
    ? 'task_type, entry_id, status, payload, content_hash, max_retries, project_id, priority, created_at'
    : 'task_type, entry_id, status, payload, max_retries, project_id, priority, created_at';
  const params: unknown[] = [
    input.task_type, input.entry_id, TaskStatus.PENDING, JSON.stringify(input.payload),
  ];
  if (hasHash) params.push(contentHash);
  params.push(input.max_retries ?? 3, input.project_id ?? null, input.priority ?? 0);
  return {
    sql: `INSERT INTO pending_tasks (${columns}) VALUES (?, ?, ?, ?, ${hasHash ? '?, ' : ''}?, ?, ?, ${nowSql})`,
    params,
  };
}
