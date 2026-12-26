/**
 * SA4E-481: Pure validation, idempotency hashing, and read-only snapshot preview helpers
 * extracted from `ref-finalize-service.ts` to keep every file ≤ 200 lines.
 */
import { createHash } from 'node:crypto';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { selectPrunableSnapshotIds, type SnapshotRow } from '../../../engine/db/snapshot-retention.js';
import { isDefaultBranch, isSentinelRef, validateRefName } from '../../../shared/git-ref-normalizer.js';
import { isValidCommitSha } from './ref-merge-verifier.js';
import { REF_ERROR_CODES, RefOperationError, type FinalizeRequest } from './ref-models.js';

/** Compute deterministic SHA-256 hash over canonical finalize request payload (SEC-06). */
export function computePayloadHash(req: FinalizeRequest, refName: string, mergedInto: string): string {
  const canonical = JSON.stringify({
    projectId: req.projectId, refName, mergedInto,
    commitSha: req.commitSha ?? null, override: Boolean(req.override),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/** Validate finalize target request fields before authz/DB calls. */
export function normalizeAndValidateTarget(req: FinalizeRequest): { refName: string; mergedInto: string } {
  if (!req.projectId || !req.projectId.trim()) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'projectId is required');
  }
  const refCheck = validateRefName(req.refName);
  if (!refCheck.ok) throw new RefOperationError(REF_ERROR_CODES.INVALID_REF_NAME, 400, refCheck.error);
  const targetCheck = validateRefName(req.mergedInto);
  if (!targetCheck.ok) throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, `Invalid mergedInto: ${targetCheck.error}`);
  if (!isValidCommitSha(req.commitSha)) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'Invalid commitSha format');
  }
  if (isSentinelRef(refCheck.refName) || refCheck.refName === targetCheck.refName || isDefaultBranch(refCheck.refName)) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_FINALIZE_TARGET, 422, 'Cannot finalize sentinel, self, or default branch');
  }
  return { refName: refCheck.refName, mergedInto: targetCheck.refName };
}

/** Read-only count of snapshots that would become prunable after detaching `refName` (TDD §5.5). */
export async function countObsoleteSnapshots(db: DatabaseAdapter, projectId: string, refName: string): Promise<number> {
  try {
    const snapshots = await db.allAsync<SnapshotRow>(
      'SELECT id, project_id, status, created_at FROM code_index_snapshot WHERE project_id = ?', [projectId],
    );
    const activeRows = await db.allAsync<{ ref_name: string; active_code_index_snapshot_id: string | null }>(
      `SELECT ref_name, active_code_index_snapshot_id FROM repository_ref_index_state
       WHERE project_id = ? AND active_code_index_snapshot_id IS NOT NULL`, [projectId],
    );
    const activeIds = new Set(
      activeRows.filter((r) => r.ref_name !== refName && r.ref_name !== `refs/heads/${refName}`)
        .map((r) => r.active_code_index_snapshot_id!).filter(Boolean),
    );
    return selectPrunableSnapshotIds(snapshots, activeIds, { keepReady: 2, staleBuildingHours: 24 }).length;
  } catch {
    return 0;
  }
}
