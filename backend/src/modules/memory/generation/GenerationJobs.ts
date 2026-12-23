/**
 * GenerationJobs — async job store over the v022 `generation_jobs` table
 * (SA4E-462, TDD §4.1, §6.4, §7.2). OI-07 deferred the full async worker; the
 * table + lifecycle (submit → pending → done|failed) are delivered here so
 * the status endpoint contract exists. Jobs carry `owner_sub` (JWT sub) and a
 * status read returns 404 on owner mismatch — no enumeration (TDD §7.2).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { GenerateRequest, GenerateResponse } from './types.js';

/** The §6.4 purge window — jobs older than 24h are considered purged. */
export const JOB_PURGE_AFTER_MS = 24 * 60 * 60 * 1000;

export interface JobRow {
  id: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  query: string;
  project_id: string;
  actor: string;
  owner_sub: string | null;
  result: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

/** Result of a status lookup — discriminated for the §6.4 status codes. */
export type JobLookup =
  | { found: true; row: JobRow }
  | { found: false; reason: 'unknown' | 'owner_mismatch' | 'purged' };

export class GenerationJobs {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Create a pending job (TDD §4.1). */
  async create(input: {
    query: string; projectId: string; actor: string; ownerSub: string;
  }): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.runAsync(
      `INSERT INTO generation_jobs (id, status, query, project_id, actor, owner_sub)
       VALUES (?, 'pending', ?, ?, ?, ?)`,
      [id, input.query, input.projectId, input.actor, input.ownerSub],
    );
    return id;
  }

  /** Mark a job running/done/failed and attach the payload. */
  async transition(
    id: string, status: JobRow['status'], payload?: Record<string, unknown>,
  ): Promise<void> {
    const json = payload ? JSON.stringify(payload) : null;
    if (status === 'done' || status === 'failed') {
      const column = status === 'done' ? 'result' : 'error';
      await this.db.runAsync(
        `UPDATE generation_jobs SET status = ?, ${column} = ?, completed_at = ? WHERE id = ?`,
        [status, json, new Date().toISOString(), id],
      );
      return;
    }
    await this.db.runAsync('UPDATE generation_jobs SET status = ? WHERE id = ?', [status, id]);
  }

  /**
   * Owner-bound status read (§7.2): unknown → 404, other owner's job → 404
   * (no enumeration), older than the purge window → 'purged' (410).
   */
  async lookup(id: string, ownerSub: string): Promise<JobLookup> {
    const row = await this.db.getAsync<JobRow>(
      'SELECT * FROM generation_jobs WHERE id = ?', [id],
    );
    if (!row) return { found: false, reason: 'unknown' };
    if (row.owner_sub && row.owner_sub !== ownerSub) {
      return { found: false, reason: 'owner_mismatch' };
    }
    if (this.isPurged(row)) return { found: false, reason: 'purged' };
    return { found: true, row };
  }

  private isPurged(row: JobRow): boolean {
    const createdAt = Date.parse(row.created_at.endsWith('Z') ? row.created_at : `${row.created_at}Z`);
    return Number.isFinite(createdAt) && Date.now() - createdAt > JOB_PURGE_AFTER_MS;
  }

  /**
   * §6.4 submit path: persist a pending row, run the pipeline in-process,
   * then transition to done|failed. Returns the 202 payload.
   */
  async submitAndRun(
    generate: (req: GenerateRequest) => Promise<GenerateResponse>,
    req: GenerateRequest, ownerSub: string,
  ): Promise<{ job_id: string; status_url: string }> {
    const jobId = await this.create({
      query: req.query, projectId: req.projectId, actor: req.actor, ownerSub,
    });
    void generate(req).then(
      (result) => this.transition(jobId, 'done', result as unknown as Record<string, unknown>),
      (err) => this.transition(jobId, 'failed', {
        error: err instanceof Error ? err.message.slice(0, 200) : String(err),
      }),
    );
    return { job_id: jobId, status_url: `/api/v1/generate/${jobId}` };
  }

  /** The HTTP-shaped status read: 200 | 404 unknown/owner | 410 purged. */
  async readStatus(id: string, ownerSub: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const lookup = await this.lookup(id, ownerSub);
    if (lookup.found) {
      const payload = lookup.row.result
        ? (JSON.parse(lookup.row.result) as Record<string, unknown>)
        : { answer: null };
      return { status: 200, body: { job_id: id, status: lookup.row.status, ...payload } };
    }
    if (lookup.reason === 'purged') {
      return { status: 410, body: { error: 'JOB_PURGED', message: 'job older than 24h was purged' } };
    }
    return { status: 404, body: { error: 'JOB_NOT_FOUND', message: 'job not found' } };
  }
}
