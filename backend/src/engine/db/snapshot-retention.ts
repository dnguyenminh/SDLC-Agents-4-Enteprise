/**
 * SA4E-459 — Automatic retention policy for `code_index_snapshot`.
 *
 * Prevents unbounded DB growth (previously 90 snapshots / 13 GB) by keeping
 * only the newest `keepReady` READY snapshots per project, protecting every
 * snapshot referenced by `repository_ref_index_state.active_code_index_snapshot_id`,
 * and pruning abandoned `BUILDING` snapshots older than `staleBuildingHours`.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

export interface SnapshotRow {
  id: string;
  project_id: string;
  status: string;
  created_at: string;
}

export interface SnapshotRetentionPolicy {
  /** Number of newest READY snapshots to retain per project (default 2). */
  keepReady?: number;
  /** Delete abandoned BUILDING snapshots older than this age (default 24h). */
  staleBuildingHours?: number;
  /** Current timestamp in ms (injectable for tests). */
  nowMs?: number;
}

export interface SnapshotRetentionResult {
  candidateIds: string[];
  deletedSnapshots: number;
}

/** Pure selector: returns snapshot IDs eligible for deletion (never deletes active refs). */
export function selectPrunableSnapshotIds(
  snapshots: readonly SnapshotRow[],
  activeIds: ReadonlySet<string>,
  policy: SnapshotRetentionPolicy = {},
): string[] {
  const keepReady = Math.max(1, policy.keepReady ?? 2);
  const staleCutoffMs = (policy.nowMs ?? Date.now()) - (policy.staleBuildingHours ?? 24) * 3600_000;
  const byProject = new Map<string, SnapshotRow[]>();
  for (const s of snapshots) {
    const list = byProject.get(s.project_id) ?? [];
    list.push(s);
    byProject.set(s.project_id, list);
  }
  const prunable: string[] = [];
  for (const rows of byProject.values()) {
    const sorted = [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    let keptReady = 0;
    for (const row of sorted) {
      if (activeIds.has(row.id)) {
        if (row.status === 'READY') keptReady += 1;
        continue;
      }
      if (row.status === 'READY') {
        if (keptReady < keepReady) keptReady += 1;
        else prunable.push(row.id);
      } else if (row.status === 'BUILDING' && Date.parse(row.created_at) < staleCutoffMs) {
        prunable.push(row.id);
      }
    }
  }
  return prunable;
}

/** Deletes the given snapshot IDs in child -> parent FK order (PostgreSQL V6 schema). */
async function deleteSnapshotTree(db: DatabaseAdapter, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const ph = ids.map(() => '?').join(', ');
  const params = [...ids];
  await db.runAsync(`DELETE FROM relationship_evidence WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM symbol_relationship WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM symbol_occurrence_resolution WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM symbol_occurrence WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM code_embedding WHERE chunk_id IN (SELECT id FROM code_chunk WHERE snapshot_id IN (${ph}))`, params);
  await db.runAsync(`DELETE FROM code_chunk_fts WHERE chunk_id IN (SELECT id FROM code_chunk WHERE snapshot_id IN (${ph}))`, params);
  await db.runAsync(`DELETE FROM code_chunk WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM dependency_resolution_snapshot WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM code_symbol WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM code_module WHERE snapshot_id IN (${ph})`, params);
  await db.runAsync(`DELETE FROM embedding_set WHERE code_index_snapshot_id IN (${ph})`, params);
  const res = await db.runAsync(`DELETE FROM code_index_snapshot WHERE id IN (${ph})`, params);
  return res.changes ?? ids.length;
}

/** Runs snapshot retention (supports `dryRun: true` to preview candidate IDs safely). */
export async function runSnapshotRetention(
  db: DatabaseAdapter,
  policy: SnapshotRetentionPolicy & { dryRun?: boolean } = {},
): Promise<SnapshotRetentionResult> {
  const snapshots = await db.allAsync<SnapshotRow>(
    'SELECT id, project_id, status, created_at FROM code_index_snapshot',
    [],
  );
  const activeRows = await db.allAsync<{ active_code_index_snapshot_id: string | null }>(
    'SELECT active_code_index_snapshot_id FROM repository_ref_index_state WHERE active_code_index_snapshot_id IS NOT NULL',
    [],
  );
  const activeIds = new Set(activeRows.map((r) => r.active_code_index_snapshot_id!).filter(Boolean));
  const candidateIds = selectPrunableSnapshotIds(snapshots, activeIds, policy);
  if (policy.dryRun || candidateIds.length === 0) {
    return { candidateIds, deletedSnapshots: 0 };
  }
  const deletedSnapshots = await deleteSnapshotTree(db, candidateIds);
  return { candidateIds, deletedSnapshots };
}
