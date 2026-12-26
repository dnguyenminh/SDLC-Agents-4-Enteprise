/**
 * SA4E-413 / SA4E-414 — Git revision discovery & repository/commit/snapshot bootstrap.
 * Git calls go through snapshot-git-runner (shell:false). The deterministic non-git
 * fallback applies ONLY when git answered "not a repository", never on a timeout.
 */

import { createHash, randomUUID } from 'node:crypto';
import * as path from 'node:path';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { runGit } from './snapshot-git-runner.js';
import { computeRepoKey } from '../../shared/git-ref-normalizer.js';

export interface GitRevisionInfo {
  commitSha: string;
  parentShas: string[];
  refName: string;
  refType: 'BRANCH' | 'TAG';
  author: string | null;
  committer: string | null;
  committedAt: string | null;
  originUrl: string | null;
  isGitRepo: boolean;
}

export interface BootstrapResult {
  repositoryId: string;
  commitId: string;
  snapshotId: string;
  alreadyReady: boolean;
}


function fallbackRevision(workspace: string, fileFingerprints: string[]): GitRevisionInfo {
  const digest = createHash('sha256')
    .update(`${path.resolve(workspace)}|${[...fileFingerprints].sort().join(',')}`)
    .digest('hex');
  return {
    commitSha: `workspace:${digest}`, parentShas: [], refName: 'refs/heads/workspace',
    refType: 'BRANCH', author: null, committer: null,
    committedAt: new Date().toISOString(), originUrl: null, isGitRepo: false,
  };
}

/** Discover Git HEAD/parents/ref safely (shell:false); deterministic fallback for non-git workspaces. */
export function ensureGitRevision(workspace: string, fileFingerprints: string[] = []): GitRevisionInfo {
  const head = runGit(workspace, ['rev-parse', 'HEAD']);
  if (!head) return fallbackRevision(workspace, fileFingerprints);
  const revList = runGit(workspace, ['rev-list', '--parents', '-n', '1', 'HEAD']) ?? head;
  const parentShas = revList.split(/\s+/).slice(1).filter(Boolean);
  const symRef = runGit(workspace, ['symbolic-ref', 'HEAD']);
  const meta = (runGit(workspace, ['show', '-s', '--format=%an%x00%cn%x00%cI', 'HEAD']) ?? '').split('\0');
  const originUrl = runGit(workspace, ['config', '--get', 'remote.origin.url']);
  return {
    commitSha: head, parentShas, refName: symRef || 'refs/heads/detached', refType: 'BRANCH',
    author: meta[0] || null, committer: meta[1] || null, committedAt: meta[2] || null,
    originUrl: originUrl || null, isGitRepo: true,
  };
}

async function upsertRepository(
  db: QueryDatabaseAdapter, projectId: string, displayName: string, originUrl: string | null,
): Promise<string> {
  const repoKey = computeRepoKey(projectId, displayName, originUrl);
  const byKey = await db.getAsync<{ id: string }>(
    `SELECT id FROM repository WHERE project_id = ? AND repo_key = ?`, [projectId, repoKey],
  ).catch(() => undefined);
  if (byKey) return byKey.id;
  const row = await db.getAsync<{ id: string }>(
    `SELECT id FROM repository WHERE project_id = ? AND display_name = ?`, [projectId, displayName],
  );
  if (row) {
    await db.runAsync(`UPDATE repository SET repo_key = ? WHERE id = ? AND repo_key IS NULL`, [repoKey, row.id]).catch(() => undefined);
    return row.id;
  }
  const id = randomUUID();
  try {
    await db.runAsync(
      `INSERT INTO repository (id, project_id, origin_url, display_name, repo_key) VALUES (?, ?, ?, ?, ?)`,
      [id, projectId, originUrl, displayName, repoKey],
    );
  } catch {
    await db.runAsync(
      `INSERT INTO repository (id, project_id, origin_url, display_name) VALUES (?, ?, ?, ?)`,
      [id, projectId, originUrl, displayName],
    );
  }
  return id;
}

async function upsertCommit(
  db: QueryDatabaseAdapter, projectId: string, repoId: string, sha: string,
  meta?: { author: string | null; committer: string | null; committedAt: string | null },
): Promise<string> {
  const row = await db.getAsync<{ id: string }>(
    `SELECT id FROM git_commit WHERE repository_id = ? AND commit_sha = ?`, [repoId, sha],
  );
  if (row) return row.id;
  const id = randomUUID();
  await db.runAsync(
    `INSERT INTO git_commit (id, project_id, repository_id, commit_sha, author, committer, committed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, projectId, repoId, sha, meta?.author ?? null, meta?.committer ?? null, meta?.committedAt ?? null],
  );
  return id;
}

async function upsertGitParents(
  db: QueryDatabaseAdapter, projectId: string, repoId: string, commitId: string, parentShas: string[],
): Promise<void> {
  for (let i = 0; i < parentShas.length; i++) {
    const parentId = await upsertCommit(db, projectId, repoId, parentShas[i]);
    const exists = await db.getAsync<{ c: number }>(
      `SELECT 1 AS c FROM git_commit_parent WHERE commit_id = ? AND parent_commit_id = ?`, [commitId, parentId],
    );
    if (!exists) {
      await db.runAsync(
        `INSERT INTO git_commit_parent (project_id, commit_id, parent_commit_id, parent_order) VALUES (?, ?, ?, ?)`,
        [projectId, commitId, parentId, i],
      );
    }
  }
}

async function upsertGitRef(
  db: QueryDatabaseAdapter, projectId: string, repoId: string, commitId: string, rev: GitRevisionInfo,
): Promise<void> {
  const now = new Date().toISOString();
  const exists = await db.getAsync<{ c: number }>(
    `SELECT 1 AS c FROM git_ref WHERE repository_id = ? AND ref_name = ?`, [repoId, rev.refName],
  );
  if (exists) {
    await db.runAsync(
      `UPDATE git_ref SET target_commit_id = ?, updated_at = ? WHERE repository_id = ? AND ref_name = ?`,
      [commitId, now, repoId, rev.refName],
    );
    return;
  }
  await db.runAsync(
    `INSERT INTO git_ref (project_id, repository_id, ref_name, ref_type, target_commit_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [projectId, repoId, rev.refName, rev.refType, commitId, now],
  );
}

async function cleanupFailedSnapshot(db: QueryDatabaseAdapter, snapshotId: string): Promise<void> {
  await db.runAsync(
    `DELETE FROM code_embedding WHERE embedding_set_id IN (SELECT id FROM embedding_set WHERE code_index_snapshot_id = ?)`,
    [snapshotId],
  );
  await db.runAsync(`DELETE FROM embedding_set WHERE code_index_snapshot_id = ?`, [snapshotId]);
  await db.runAsync(`DELETE FROM code_chunk_fts WHERE chunk_id IN (SELECT id FROM code_chunk WHERE snapshot_id = ?)`, [snapshotId]);
  const tables = [
    'code_chunk', 'relationship_evidence', 'symbol_relationship', 'symbol_occurrence_resolution',
    'symbol_occurrence', 'dependency_resolution_snapshot', 'code_symbol', 'code_module',
  ];
  for (const tbl of tables) await db.runAsync(`DELETE FROM ${tbl} WHERE snapshot_id = ?`, [snapshotId]);
}

/** Upsert repo/commit/ref and resolve or create the target code_index_snapshot row. */
export async function bootstrapRepositoryAndSnapshot(
  db: QueryDatabaseAdapter,
  opts: { projectId: string; displayName: string; revision: GitRevisionInfo; configFingerprint: string; modelVersion: string },
): Promise<BootstrapResult> {
  const repositoryId = await upsertRepository(db, opts.projectId, opts.displayName, opts.revision.originUrl);
  const commitId = await upsertCommit(db, opts.projectId, repositoryId, opts.revision.commitSha, opts.revision);
  await upsertGitParents(db, opts.projectId, repositoryId, commitId, opts.revision.parentShas);
  await upsertGitRef(db, opts.projectId, repositoryId, commitId, opts.revision);
  const existing = await db.getAsync<{ id: string; status: string }>(
    `SELECT id, status FROM code_index_snapshot
     WHERE repository_id = ? AND commit_id = ? AND config_fingerprint = ? AND code_model_version = ?`,
    [repositoryId, commitId, opts.configFingerprint, opts.modelVersion],
  );
  if (existing?.status === 'READY') return { repositoryId, commitId, snapshotId: existing.id, alreadyReady: true };
  if (existing && (existing.status === 'PENDING' || existing.status === 'FAILED')) {
    if (existing.status === 'FAILED') await cleanupFailedSnapshot(db, existing.id);
    return { repositoryId, commitId, snapshotId: existing.id, alreadyReady: false };
  }
  const snapshotId = randomUUID();
  const fp = existing ? `${opts.configFingerprint}:${snapshotId.slice(0, 8)}` : opts.configFingerprint;
  await db.runAsync(
    `INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
    [snapshotId, opts.projectId, repositoryId, commitId, fp, opts.modelVersion],
  );
  return { repositoryId, commitId, snapshotId, alreadyReady: false };
}

