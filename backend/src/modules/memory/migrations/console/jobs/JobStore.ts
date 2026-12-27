/**
 * SA4E-479 — JobStore: persistence of `migration_jobs` (TDD 9). Insert and runner-owned updates
 * only; no delete path. Portable SQL (`?` placeholders) for SQLite and PostgreSQL.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import type { JobRecord, JobState } from '../models/JobRecord.js';

/** Fields the runner may change. */
export type JobPatch = Partial<Pick<JobRecord, 'state' | 'progressDone' | 'progressTotal' | 'logTail' | 'errorCode' | 'startedAt' | 'endedAt'>>;

/** Record field -> column. */
const COLUMNS: Record<keyof JobPatch, string> = {
  state: 'state', progressDone: 'progress_done', progressTotal: 'progress_total', logTail: 'log_tail',
  errorCode: 'error_code', startedAt: 'started_at', endedAt: 'ended_at',
};

/** Order columns accepted by `listBy` (whitelist — no injection surface). */
const LIST_ORDER_COLUMNS = { started_at: 'started_at', ended_at: 'ended_at' } as const;

/** Order column accepted by the read-only listing. */
export type JobListOrder = keyof typeof LIST_ORDER_COLUMNS;

/** Row -> record. */
function toRecord(r: Record<string, any>): JobRecord {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    jobId: r.job_id, migrationId: r.migration_id, kind: r.kind, state: r.state, planHash: r.plan_hash ?? null,
    databaseName: r.database_name, userId: r.user_id, backupId: r.backup_id ?? null,
    progressDone: num(r.progress_done), progressTotal: num(r.progress_total), logTail: r.log_tail ?? '',
    errorCode: r.error_code ?? null, startedAt: r.started_at ?? null, endedAt: r.ended_at ?? null,
  };
}

/** Repository of the job rows. */
export class JobStore {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Insert a new job row. */
  async insert(job: JobRecord): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO migration_jobs (job_id, migration_id, kind, state, plan_hash, database_name, user_id, backup_id,
        progress_done, progress_total, log_tail, error_code, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [job.jobId, job.migrationId, job.kind, job.state, job.planHash, job.databaseName, job.userId, job.backupId,
        job.progressDone, job.progressTotal, job.logTail, job.errorCode, job.startedAt, job.endedAt]);
  }

  /** Update runner-owned fields. */
  async update(jobId: string, patch: JobPatch): Promise<void> {
    const keys = (Object.keys(patch) as (keyof JobPatch)[]).filter((k) => patch[k] !== undefined);
    if (keys.length === 0) return;
    const set = keys.map((k) => `${COLUMNS[k]} = ?`).join(', ');
    await this.db.runAsync(`UPDATE migration_jobs SET ${set} WHERE job_id = ?`, [...keys.map((k) => patch[k]), jobId]);
  }

  /** One job, or null. */
  async get(jobId: string): Promise<JobRecord | null> {
    const row = await this.db.getAsync<Record<string, any>>('SELECT * FROM migration_jobs WHERE job_id = ?', [jobId]);
    return row ? toRecord(row) : null;
  }

  /** Jobs in the given states (startup recovery, resume on page load). */
  async findByStates(states: readonly JobState[]): Promise<JobRecord[]> {
    const marks = states.map(() => '?').join(', ');
    const rows = await this.db.allAsync<Record<string, any>>(`SELECT * FROM migration_jobs WHERE state IN (${marks})`, [...states]);
    return rows.map(toRecord);
  }

  /** The most recent job of a migration (status `failed` derivation). */
  async latestFor(migrationId: string): Promise<JobRecord | null> {
    const row = await this.db.getAsync<Record<string, any>>(
      'SELECT * FROM migration_jobs WHERE migration_id = ? ORDER BY started_at DESC LIMIT 1', [migrationId]);
    return row ? toRecord(row) : null;
  }

  /**
   * Read-only listing: jobs in the given states, newest first by the order
   * column, optional cap (Admin console list — SA4E-479 Delta 2). The write
   * contract (insert/update) is unchanged.
   */
  async listBy(states: readonly JobState[], order: JobListOrder, limit?: number): Promise<JobRecord[]> {
    if (states.length === 0) return [];
    const marks = states.map(() => '?').join(', ');
    const cap = limit === undefined ? '' : ' LIMIT ?';
    const params = limit === undefined ? [...states] : [...states, limit];
    const rows = await this.db.allAsync<Record<string, any>>(
      `SELECT * FROM migration_jobs WHERE state IN (${marks}) ORDER BY ${LIST_ORDER_COLUMNS[order]} DESC${cap}`,
      params);
    return rows.map(toRecord);
  }
}
