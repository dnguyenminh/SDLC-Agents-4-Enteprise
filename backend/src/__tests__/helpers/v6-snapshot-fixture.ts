/**
 * SA4E-481 (ADR-04): V6 snapshot fixture helper for SQLite temp DB tests.
 * Seeds real V6 `repository`, `git_commit`, `code_index_snapshot`, and
 * `repository_ref_index_state` rows so `runSnapshotRetention()` and
 * `countObsoleteSnapshots()` can be verified without touching `snapshot-retention.ts`.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

const V6_TABLES_DDL = `
  CREATE TABLE IF NOT EXISTS repository (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, display_name TEXT NOT NULL,
    repo_key TEXT, origin_url TEXT, UNIQUE (project_id, display_name)
  );
  CREATE TABLE IF NOT EXISTS git_commit (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, repository_id TEXT NOT NULL,
    commit_sha TEXT NOT NULL, UNIQUE (repository_id, commit_sha)
  );
  CREATE TABLE IF NOT EXISTS code_index_snapshot (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, repository_id TEXT NOT NULL,
    commit_id TEXT NOT NULL, config_fingerprint TEXT NOT NULL, code_model_version TEXT NOT NULL,
    status TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS repository_ref_index_state (
    project_id TEXT NOT NULL, repository_id TEXT NOT NULL, ref_name TEXT NOT NULL,
    active_code_index_snapshot_id TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (repository_id, ref_name)
  );
`;

/** Ensure V6 snapshot tables exist on minimal SQLite DBs (no-op on `makeTempDb()`). */
export async function createV6SnapshotTables(db: DatabaseAdapter): Promise<void> {
  await db.execAsync(V6_TABLES_DDL);
}

/** Ensure repository and commit parent rows exist for FK-safe snapshot seeding. */
async function ensureRepoAndCommit(db: DatabaseAdapter, projectId: string, repoId: string, commitId: string): Promise<void> {
  await db.runAsync(
    'INSERT OR IGNORE INTO repository (id, project_id, display_name) VALUES (?, ?, ?)',
    [repoId, projectId, repoId],
  );
  await db.runAsync(
    'INSERT OR IGNORE INTO git_commit (id, project_id, repository_id, commit_sha) VALUES (?, ?, ?, ?)',
    [commitId, projectId, repoId, commitId],
  );
}

/** Seed one `code_index_snapshot` row respecting real V6 FK constraints. */
export async function seedSnapshot(
  db: DatabaseAdapter,
  opts: { id: string; projectId: string; status: string; createdAt: string; repoId?: string },
): Promise<void> {
  const repoId = opts.repoId ?? `repo-${opts.projectId}`;
  const commitId = `c-${opts.id}`;
  await ensureRepoAndCommit(db, opts.projectId, repoId, commitId);
  await db.runAsync(
    `INSERT INTO code_index_snapshot
     (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status, created_at)
     VALUES (?, ?, ?, ?, 'fp-1', 'v1', ?, ?)`,
    [opts.id, opts.projectId, repoId, commitId, opts.status, opts.createdAt],
  );
}

/** Bind a branch ref to an active snapshot in `repository_ref_index_state`. */
export async function seedRefPointer(
  db: DatabaseAdapter, projectId: string, refName: string, snapshotId: string, repoId?: string,
): Promise<void> {
  const rid = repoId ?? `repo-${projectId}`;
  await db.runAsync(
    `INSERT OR REPLACE INTO repository_ref_index_state
     (project_id, repository_id, ref_name, active_code_index_snapshot_id, generation)
     VALUES (?, ?, ?, ?, 1)`,
    [projectId, rid, refName, snapshotId],
  );
}

/** Count remaining snapshots for a project. */
export async function countSnapshots(db: DatabaseAdapter, projectId: string): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM code_index_snapshot WHERE project_id = ?',
    [projectId],
  );
  return Number(row?.cnt ?? 0);
}
