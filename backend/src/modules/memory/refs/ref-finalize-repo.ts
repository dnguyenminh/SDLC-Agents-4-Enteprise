/**
 * SA4E-481: RefFinalizeRepository — dialect-safe SQLite/PostgreSQL persistence for finalize & active refs.
 * Enforces SEC-04 (explicit scope/ref_name/archived_at guards), ADR-04 (detach pointer before retention),
 * and ADR-06 (append-only kb_ref_finalize_audit — zero update/delete methods).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ActiveRefItem, MergeStatus, TriggerSource, VerificationSource } from './ref-models.js';

export interface CandidateWorkspaceRow {
  id: number;
  source: string | null;
  content: string;
  summary: string;
  user_id: string | null;
  owner: string | null;
}

export interface FinalizePlan {
  promoteRows: CandidateWorkspaceRow[];
  promoteSources: string[];
  supersedeCount: number;
  archiveRows: CandidateWorkspaceRow[];
}

export interface AuditInsertInput {
  projectId: string; refName: string; mergedInto: string; actor: string;
  triggerSource: TriggerSource; verificationSource: VerificationSource; mergeStatus: MergeStatus;
  mergeCommitSha: string | null; mergedAt: string | null; prUrl: string | null; checkedBy: string | null;
  override: boolean; promoteCount: number; supersedeCount: number; archiveCount: number;
  idempotencyKey: string | null; payloadHash: string | null;
}

export interface AuditRow {
  id: number; project_id: string; ref_name: string; merged_into: string; actor: string;
  verification_source: VerificationSource; merge_status: MergeStatus;
  merge_commit_sha: string | null; merged_at: string | null; pr_url: string | null; checked_by: string | null;
  override: number | boolean; promote_count: number; supersede_count: number; archive_count: number;
  idempotency_key: string | null; payload_hash: string | null;
}

export class RefFinalizeRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Load active WORKSPACE rows strictly scoped to `(projectId, refName)` (SEC-04). */
  async loadWorkspaceCandidates(projectId: string, refName: string): Promise<CandidateWorkspaceRow[]> {
    return this.db.allAsync<CandidateWorkspaceRow>(
      `SELECT id, source, content, summary, user_id, owner FROM knowledge_entries
       WHERE project_id = ? AND scope = 'WORKSPACE' AND archived = 0 AND ref_name = ? AND ref_name IS NOT NULL`,
      [projectId, refName],
    );
  }

  /** Compute promote / supersede / archive plan without mutating DB. */
  async computePlan(projectId: string, refName: string): Promise<FinalizePlan> {
    const rows = await this.loadWorkspaceCandidates(projectId, refName);
    const promoteRows = rows.filter((r) => r.source !== null && r.source.trim().length > 0);
    const archiveRows = rows.filter((r) => !r.source || r.source.trim().length === 0);
    const promoteSources = [...new Set(promoteRows.map((r) => r.source!))];
    const supersedeCount = await this.countSupersedeTargets(projectId, promoteSources);
    return { promoteRows, promoteSources, supersedeCount, archiveRows };
  }

  /** Count active PROJECT rows (`ref_name IS NULL`) that will be superseded. */
  private async countSupersedeTargets(projectId: string, sources: string[]): Promise<number> {
    if (sources.length === 0) return 0;
    const ph = sources.map(() => '?').join(', ');
    const row = await this.db.getAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM knowledge_entries
       WHERE project_id = ? AND scope = 'PROJECT' AND archived = 0 AND ref_name IS NULL AND source IN (${ph})`,
      [projectId, ...sources],
    );
    return Number(row?.cnt ?? 0);
  }

  /** Archive active PROJECT rows (`ref_name IS NULL`) matching promoted sources (SEC-04). */
  async supersedeProjectRows(projectId: string, sources: string[], nowIso: string): Promise<number> {
    if (sources.length === 0) return 0;
    const ph = sources.map(() => '?').join(', ');
    const res = await this.db.runAsync(
      `UPDATE knowledge_entries SET archived = 1, archived_at = ?
       WHERE project_id = ? AND scope = 'PROJECT' AND archived = 0 AND ref_name IS NULL AND source IN (${ph})`,
      [nowIso, projectId, ...sources],
    );
    return Number(res.changes ?? 0);
  }

  /** Promote target WORKSPACE rows to PROJECT (`ref_name = NULL`). */
  async promoteWorkspaceRows(projectId: string, refName: string, entryIds: number[], nowIso: string): Promise<number> {
    if (entryIds.length === 0) return 0;
    const ph = entryIds.map(() => '?').join(', ');
    const res = await this.db.runAsync(
      `UPDATE knowledge_entries SET scope = 'PROJECT', ref_name = NULL, updated_at = ?
       WHERE project_id = ? AND scope = 'WORKSPACE' AND archived = 0 AND ref_name = ? AND id IN (${ph})`,
      [nowIso, projectId, refName, ...entryIds],
    );
    return Number(res.changes ?? 0);
  }

  /** Persist masked content/summary before promoting a flagged entry (SEC-11). */
  async applyMaskToEntry(entryId: number, maskedContent: string, maskedSummary: string): Promise<void> {
    await this.db.runAsync(
      `UPDATE knowledge_entries SET content = ?, summary = ? WHERE id = ?`,
      [maskedContent, maskedSummary, entryId],
    );
    try {
      const maskedVal = this.db.getEngine() === 'postgresql' ? 'TRUE' : '1';
      await this.db.runAsync(`UPDATE knowledge_chunk SET masked = ${maskedVal} WHERE entry_id = ?`, [entryId]);
    } catch { /* knowledge_chunk may not be populated in minimal unit DBs */ }
  }

  /** Archive leftover WORKSPACE rows for `(projectId, refName)` with `archived_at` (SEC-04). */
  async archiveRemaining(projectId: string, refName: string, nowIso: string): Promise<number> {
    const res = await this.db.runAsync(
      `UPDATE knowledge_entries SET archived = 1, archived_at = ?
       WHERE project_id = ? AND scope = 'WORKSPACE' AND archived = 0 AND ref_name = ? AND ref_name IS NOT NULL`,
      [nowIso, projectId, refName],
    );
    return Number(res.changes ?? 0);
  }

  /** Look up an existing audit row by idempotency key (ADR-06). */
  async findByIdempotencyKey(key: string): Promise<AuditRow | undefined> {
    return this.db.getAsync<AuditRow>(
      `SELECT id, project_id, ref_name, merged_into, actor, verification_source, merge_status,
              merge_commit_sha, merged_at, pr_url, checked_by, override,
              promote_count, supersede_count, archive_count, idempotency_key, payload_hash
       FROM kb_ref_finalize_audit WHERE idempotency_key = ?`,
      [key],
    );
  }

  /** Insert an immutable finalize audit row (append-only, zero update/delete methods). */
  async insertAudit(input: AuditInsertInput): Promise<number> {
    const isPg = this.db.getEngine() === 'postgresql';
    const sql = `INSERT INTO kb_ref_finalize_audit (
      project_id, ref_name, merged_into, actor, trigger_source, verification_source,
      merge_status, merge_commit_sha, merged_at, pr_url, checked_by, override,
      promote_count, supersede_count, archive_count, idempotency_key, payload_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const params = [
      input.projectId, input.refName, input.mergedInto, input.actor, input.triggerSource,
      input.verificationSource, input.mergeStatus, input.mergeCommitSha, input.mergedAt,
      input.prUrl, input.checkedBy, isPg ? input.override : (input.override ? 1 : 0),
      input.promoteCount, input.supersedeCount, input.archiveCount,
      input.idempotencyKey, input.payloadHash,
    ];
    if (isPg) {
      const row = await this.db.getAsync<{ id: number }>(`${sql} RETURNING id`, params);
      return Number(row?.id ?? 0);
    }
    const res = await this.db.runAsync(sql, params);
    return Number(res.lastInsertRowid ?? 0);
  }

  /** Detach finalized ref pointer from `repository_ref_index_state` (ADR-04). */
  async detachRefIndexPointer(projectId: string, refName: string): Promise<void> {
    try {
      await this.db.runAsync(
        `DELETE FROM repository_ref_index_state WHERE project_id = ? AND (ref_name = ? OR ref_name = ?)`,
        [projectId, refName, `refs/heads/${refName}`],
      );
    } catch { /* V6 table may not exist in standalone SQLite KB DBs */ }
  }

  /** List active branch refs for `GET /api/kb/refs/active` (excludes `ref_name IS NULL`). */
  async listActiveRefs(projectId: string, includeArchived: boolean, limit: number): Promise<ActiveRefItem[]> {
    const archivedFilter = includeArchived ? '' : 'AND archived = 0';
    const rows = await this.db.allAsync<{
      ref_name: string; ws_count: number; arch_count: number; proj_count: number;
      owner: string | null; last_updated: string | null;
    }>(
      `SELECT ref_name,
              SUM(CASE WHEN scope = 'WORKSPACE' AND archived = 0 THEN 1 ELSE 0 END) AS ws_count,
              SUM(CASE WHEN archived = 1 THEN 1 ELSE 0 END) AS arch_count,
              SUM(CASE WHEN scope = 'PROJECT' AND archived = 0 THEN 1 ELSE 0 END) AS proj_count,
              MAX(COALESCE(user_id, owner)) AS owner,
              MAX(updated_at) AS last_updated
       FROM knowledge_entries
       WHERE project_id = ? AND ref_name IS NOT NULL ${archivedFilter}
       GROUP BY ref_name ORDER BY last_updated DESC LIMIT ?`,
      [projectId, limit],
    );
    return rows.map((r) => ({
      refName: r.ref_name,
      workspaceEntryCount: Number(r.ws_count ?? 0),
      archivedCount: Number(r.arch_count ?? 0),
      projectEntryCount: Number(r.proj_count ?? 0),
      owner: r.owner ?? null,
      lastUpdatedAt: r.last_updated ?? null,
      activeSnapshotId: null,
      mergeVerificationStatus: 'unknown',
    }));
  }
}
