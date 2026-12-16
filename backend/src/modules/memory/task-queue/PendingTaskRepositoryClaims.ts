/**
 * PendingTaskRepository — the create + claim paths (SA4E-44 / SA4E-468).
 *
 * Extracted from `PendingTaskRepositoryWrites.ts` (the 200-line gate — BR-18).
 *
 * SA4E-468 (TDD §7.1.4): the create path computes the content hash (the
 * dedupe key is `(entry_id, task_type, content_hash)`) and the claim path
 * honours the backoff gate (`next_attempt_at`) — the worker NEVER sleeps.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { PendingTask, CreateTaskInput } from './models.js';
import { TaskStatus } from './models.js';
import { PendingTaskRepositoryBase } from './PendingTaskRepositoryBase.js';
import { computeContentHash } from './content-hash.js';

/** The create + claim paths of the repository. */
export class PendingTaskRepositoryClaims extends PendingTaskRepositoryBase {
  constructor(db: DatabaseAdapter) { super(db); }

  /**
   * Create a task — the dedupe key is `(entry_id, task_type, content_hash)`.
   *
   * SA4E-468 (TDD §7.1.4): the content hash is part of the key, so a task
   * whose payload changed is NOT swallowed by the old one. The partial unique
   * index is the safety net of a concurrent create.
   */
  async create(input: CreateTaskInput): Promise<number> {
    const hasHash = await this.hasColumn('content_hash');
    const contentHash = hasHash ? computeContentHash(input.payload) : '';
    const dedupeSql = hasHash
      ? `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ? AND content_hash = ?
           AND status IN (?, ?) LIMIT 1`
      : `SELECT id FROM pending_tasks WHERE entry_id = ? AND task_type = ?
           AND status IN (?, ?) LIMIT 1`;
    const dedupeParams = hasHash
      ? [input.entry_id, input.task_type, contentHash, TaskStatus.PENDING, TaskStatus.PROCESSING]
      : [input.entry_id, input.task_type, TaskStatus.PENDING, TaskStatus.PROCESSING];
    const existing = await this.db.getAsync<{ id: number }>(dedupeSql, dedupeParams);
    if (existing) return existing.id;

    const columns = hasHash
      ? 'task_type, entry_id, status, payload, content_hash, max_retries, project_id, priority, created_at'
      : 'task_type, entry_id, status, payload, max_retries, project_id, priority, created_at';
    const params: unknown[] = [
      input.task_type, input.entry_id, TaskStatus.PENDING, JSON.stringify(input.payload),
    ];
    if (hasHash) params.push(contentHash);
    params.push(input.max_retries ?? 3, input.project_id ?? null, input.priority ?? 0);
    try {
      const result = await this.db.runAsync(
        `INSERT INTO pending_tasks (${columns}) VALUES (?, ?, ?, ?, ${hasHash ? '?, ' : ''}?, ?, ?, ${this.dialect.now()})`,
        params,
      );
      return result.lastInsertRowid as number;
    } catch (err) {
      // The partial unique index is the safety net for a concurrent create.
      if (!isUniqueViolation(err)) throw err;
      const race = await this.db.getAsync<{ id: number }>(dedupeSql, dedupeParams);
      if (!race) throw err;
      return race.id;
    }
  }

  async claimNext(): Promise<PendingTask | null> {
    const task = await this.db.getAsync<PendingTask>(
      `SELECT * FROM pending_tasks WHERE status = ? AND ${await this.backoffGate()}
       ORDER BY priority DESC, created_at ASC LIMIT 1`,
      [TaskStatus.PENDING],
    );
    if (!task) return null;
    const updated = await this.db.runAsync(
      `UPDATE pending_tasks SET status = ?, started_at = ${this.dialect.now()}
       WHERE id = ? AND status = ?`,
      [TaskStatus.PROCESSING, task.id, TaskStatus.PENDING],
    );
    if (updated.changes === 0) return null;
    return { ...task, status: TaskStatus.PROCESSING };
  }

  /**
   * Claim up to `count` PENDING tasks atomically.
   * Each task is claimed individually (optimistic lock on status) to avoid
   * concurrent workers racing on the same row.
   * SA4E-468: the backoff gate is a WHERE predicate — the worker never sleeps.
   */
  async claimBatch(count: number): Promise<PendingTask[]> {
    const candidates = await this.db.allAsync<PendingTask>(
      `SELECT * FROM pending_tasks WHERE status = ? AND ${await this.backoffGate()}
       ORDER BY priority DESC, created_at ASC LIMIT ?`,
      [TaskStatus.PENDING, count],
    );
    const claimed: PendingTask[] = [];
    for (const task of candidates) {
      const updated = await this.db.runAsync(
        `UPDATE pending_tasks SET status = ?, started_at = ${this.dialect.now()}
         WHERE id = ? AND status = ?`,
        [TaskStatus.PROCESSING, task.id, TaskStatus.PENDING],
      );
      if (updated.changes > 0) claimed.push({ ...task, status: TaskStatus.PROCESSING });
    }
    return claimed;
  }

  /** The backoff gate — a WHERE predicate on the claim (never a sleep). */
  protected async backoffGate(): Promise<string> {
    if (!(await this.hasColumn('next_attempt_at'))) return '1 = 1';
    return `(next_attempt_at IS NULL OR next_attempt_at <= ${this.dialect.now()})`;
  }
}

/** Is the error a unique-constraint violation? (PG 23505 / SQLite UNIQUE constraint failed) */
function isUniqueViolation(err: unknown): boolean {
  const code = String((err as { code?: string })?.code ?? '');
  if (code === '23505' || code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return true;
  const message = String((err as Error)?.message ?? err).toLowerCase();
  return message.includes('unique constraint failed') || message.includes('duplicate key value');
}
