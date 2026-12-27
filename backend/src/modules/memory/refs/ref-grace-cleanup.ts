/**
 * SA4E-481: Grace-period cleanup for archived WORKSPACE branch rows (ADR-03, SEC-04).
 * Filters strictly on `archived_at < cutoff`, NEVER on `updated_at`, and NEVER deletes
 * rows with `ref_name IS NULL` or `archived_at IS NULL`.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

const DEFAULT_GRACE_DAYS = 7;

/** Parse `KB_REF_GRACE_PERIOD_DAYS` from env (default 7 days). */
export function getGracePeriodDays(): number {
  const parsed = Number(process.env.KB_REF_GRACE_PERIOD_DAYS ?? DEFAULT_GRACE_DAYS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_GRACE_DAYS;
}

export interface GraceCleanupResult {
  deletedCount: number;
  cutoffIso: string;
  graceDays: number;
}

export class RefGraceCleanupService {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Hard-delete archived WORKSPACE entries whose `archived_at` is older than grace period. */
  async purgeExpired(opts?: { graceDays?: number; nowMs?: number; projectId?: string }): Promise<GraceCleanupResult> {
    const graceDays = opts?.graceDays ?? getGracePeriodDays();
    const nowMs = opts?.nowMs ?? Date.now();
    const cutoffIso = new Date(nowMs - graceDays * 24 * 3600_000).toISOString();
    const params: unknown[] = [cutoffIso];
    let projectClause = '';
    if (opts?.projectId && opts.projectId.trim()) {
      projectClause = ' AND project_id = ?';
      params.push(opts.projectId);
    }
    const result = await this.db.runAsync(
      `DELETE FROM knowledge_entries
       WHERE scope = 'WORKSPACE'
         AND archived = 1
         AND ref_name IS NOT NULL
         AND archived_at IS NOT NULL
         AND archived_at < ?${projectClause}`,
      params,
    );
    return { deletedCount: Number(result.changes ?? 0), cutoffIso, graceDays };
  }
}
