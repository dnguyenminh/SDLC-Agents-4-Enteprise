/**
 * SA4E-414 / SA4E-419 — SnapshotIndexBridge: wires real stages A..J into
 * SnapshotIndexPipeline.run() after IndexingEngine.runFullIndex() finishes.
 */

import { createHash } from 'node:crypto';
import * as path from 'node:path';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { createEngineEmbedder, type EngineEmbedder } from '../chunking/async-embedder.js';
import { withTransaction } from '../db/tx.js';
import { runSnapshotRetention } from '../db/snapshot-retention.js';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { SnapshotIndexPipeline } from './index-pipeline.js';
import type { PipelineHandlers, PipelineTarget } from './pipeline-types.js';
import {
  bootstrapRepositoryAndSnapshot,
  createStageAHandler,
  createStageBHandler,
  createStageCHandler,
  createStageDHandler,
  ensureGitRevision,
  type SnapshotStageSharedState,
} from './snapshot-stages-core.js';
import {
  createStageEHandlers,
  createStageFHandlers,
  createStageGHandler,
  createStageHHandler,
  createStageIHandler,
  createStageJHandler,
} from './snapshot-stages-graph.js';

export interface BuildSnapshotOptions {
  projectId: string;
  workspace: string;
  displayName?: string;
  embedder?: EngineEmbedder;
}

export interface BuildSnapshotResult {
  snapshotId: string;
  repositoryId: string;
  commitId: string;
  status: 'READY' | 'FAILED';
  skipped?: boolean;
}

const DEFAULT_CONFIG_FINGERPRINT = 'f2-bridge:v1';
const DEFAULT_CODE_MODEL_VERSION = 'v6-1.0';

/** Deterministic workspace content digest over sorted path:content_hash pairs. */
export function computeWorkspaceConfigFingerprint(fingerprints: string[]): string {
  const digest = createHash('sha256')
    .update([...fingerprints].sort().join('\n'))
    .digest('hex');
  return `${DEFAULT_CONFIG_FINGERPRINT}:${digest}`;
}

async function resolveDisplayName(
  db: QueryDatabaseAdapter, opts: BuildSnapshotOptions,
): Promise<string> {
  if (opts.displayName) return opts.displayName;
  const existing = await db.getAsync<{ display_name: string }>(
    `SELECT display_name FROM repository WHERE project_id = ? ORDER BY created_at ASC LIMIT 1`,
    [opts.projectId],
  );
  return existing?.display_name || path.basename(opts.workspace) || opts.projectId;
}

async function loadProjectFileSummary(
  db: QueryDatabaseAdapter, projectId: string,
): Promise<{ fingerprints: string[]; languages: string[] }> {
  const rows = await db.allAsync<{ relative_path: string; content_hash: string; language: string | null }>(
    `SELECT relative_path, content_hash, language FROM files WHERE project_id = ? ORDER BY relative_path`,
    [projectId],
  );
  const fingerprints = rows.map((r) => `${r.relative_path}:${r.content_hash}`);
  const languages = [...new Set(rows.map((r) => r.language).filter((l): l is string => Boolean(l)))].sort();
  return { fingerprints, languages };
}

function buildHandlers(
  db: QueryDatabaseAdapter, state: SnapshotStageSharedState, embedder: EngineEmbedder,
): PipelineHandlers {
  return {
    A_REPO_DISCOVERY: { kind: 'single', handler: createStageAHandler(db, state) },
    B_FILE_INVENTORY: { kind: 'single', handler: createStageBHandler(db, state) },
    C_MODULE_CONFIG: { kind: 'single', handler: createStageCHandler(db, state) },
    D_SYNTAX_INDEX: { kind: 'single', handler: createStageDHandler(db, state) },
    E_DEPENDENCY_RESOLUTION: { kind: 'per-language', handlers: createStageEHandlers(db, state) },
    F_SEMANTIC_INDEX: { kind: 'per-language', handlers: createStageFHandlers(db, state) },
    G_GRAPH_RECONCILE: { kind: 'single', handler: createStageGHandler(db) },
    H_CHUNK_EMBED: { kind: 'single', handler: createStageHHandler(db, state, embedder) },
    I_VALIDATION: { kind: 'single', handler: createStageIHandler(db) },
    J_ATOMIC_PUBLISH: { kind: 'single', handler: createStageJHandler(db) },
  };
}

/** Atomically upsert repository_ref_index_state (generation + 1) pointing to a READY snapshot. */
export async function publishRefIndexState(
  db: QueryDatabaseAdapter, target: PipelineTarget, refName: string,
): Promise<void> {
  const now = new Date().toISOString();
  await withTransaction(db, async () => {
    const prev = await db.getAsync<{ generation: number }>(
      `SELECT generation FROM repository_ref_index_state WHERE repository_id = ? AND ref_name = ?`,
      [target.repositoryId, refName],
    );
    const sql = prev
      ? `UPDATE repository_ref_index_state SET active_code_index_snapshot_id = ?, generation = ?, updated_at = ? WHERE repository_id = ? AND ref_name = ?`
      : `INSERT INTO repository_ref_index_state (project_id, repository_id, ref_name, active_code_index_snapshot_id, generation, updated_at) VALUES (?, ?, ?, ?, 1, ?)`;
    const params = prev
      ? [target.snapshotId, prev.generation + 1, now, target.repositoryId, refName]
      : [target.projectId, target.repositoryId, refName, target.snapshotId, now];
    await db.runAsync(sql, params);
  });
}

async function ensureRefStatePublished(
  db: QueryDatabaseAdapter, target: PipelineTarget, refName: string,
): Promise<void> {
  const existing = await db.getAsync<{ active_code_index_snapshot_id: string }>(
    `SELECT active_code_index_snapshot_id FROM repository_ref_index_state WHERE repository_id = ? AND ref_name = ?`,
    [target.repositoryId, refName],
  );
  if (existing?.active_code_index_snapshot_id === target.snapshotId) return;
  await publishRefIndexState(db, target, refName);
}

function createSharedState(
  workspace: string, displayName: string, revision: SnapshotStageSharedState['revision'], languages: string[],
): SnapshotStageSharedState {
  return {
    workspace, displayName, revision, languages,
    sfrByFileId: new Map(), moduleByName: new Map(), defaultModuleId: '',
    symbolIdMap: new Map(), symbolByName: new Map(),
  };
}

/** Build and atomically publish a READY V6 code_index_snapshot from F2 indexed tables. */
export async function buildSnapshotFromIndex(
  db: QueryDatabaseAdapter, opts: BuildSnapshotOptions,
): Promise<BuildSnapshotResult> {
  const displayName = await resolveDisplayName(db, opts);
  const { fingerprints, languages } = await loadProjectFileSummary(db, opts.projectId);
  const revision = ensureGitRevision(opts.workspace, fingerprints);
  const configFingerprint = computeWorkspaceConfigFingerprint(fingerprints);
  const boot = await bootstrapRepositoryAndSnapshot(db, {
    projectId: opts.projectId, displayName, revision, configFingerprint, modelVersion: DEFAULT_CODE_MODEL_VERSION,
  });
  const target: PipelineTarget = {
    projectId: opts.projectId, repositoryId: boot.repositoryId, commitId: boot.commitId, snapshotId: boot.snapshotId,
  };
  if (boot.alreadyReady) {
    await ensureRefStatePublished(db, target, revision.refName);
    return { ...target, status: 'READY', skipped: true };
  }
  const state = createSharedState(opts.workspace, displayName, revision, languages);
  const result = await new SnapshotIndexPipeline(db, buildHandlers(db, state, opts.embedder ?? createEngineEmbedder()), target, languages).run();
  if (result.snapshotStatus === 'READY') {
    await publishRefIndexState(db, target, revision.refName);
    // SA4E-481 (ADR-04): best-effort snapshot retention after publish — never fails/rolls back publish.
    try { await runSnapshotRetention(db as DatabaseAdapter, { keepReady: 2, staleBuildingHours: 24 }); } catch { /* best-effort */ }
  }
  return { ...target, status: result.snapshotStatus, skipped: false };
}
