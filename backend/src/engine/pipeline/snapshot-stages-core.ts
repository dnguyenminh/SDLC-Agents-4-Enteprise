/**
 * SA4E-414 / SA4E-413 — Real Snapshot Pipeline core stages (A..D).
 * Projects F2 legacy index tables (files, modules, symbols) into immutable V6
 * snapshot tables without mutating legacy tables.
 */

import { randomUUID } from 'node:crypto';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { PipelineStageContext, StageHandler } from './pipeline-types.js';
import type { GitRevisionInfo } from './snapshot-git-revision.js';

export {
  ensureGitRevision,
  bootstrapRepositoryAndSnapshot,
  type GitRevisionInfo,
  type BootstrapResult,
} from './snapshot-git-revision.js';

export interface SnapshotStageSharedState {
  workspace: string;
  displayName: string;
  revision: GitRevisionInfo;
  languages: string[];
  sfrByFileId: Map<number, string>;
  moduleByName: Map<string, string>;
  defaultModuleId: string;
  symbolIdMap: Map<number, string>;
  symbolByName: Map<string, string>;
}

interface LegacyFileRow {
  id: number;
  relative_path: string;
  content_hash: string;
  language: string;
  line_count: number;
}

interface LegacySymbolRow {
  id: number;
  file_id: number;
  name: string;
  kind: string;
  signature: string | null;
  start_line: number;
  end_line: number;
  parent_symbol: string | null;
  doc_comment: string | null;
  module: string | null;
}

/** Stage A — Verify repository, commit, and snapshot bootstrap rows exist. */
export function createStageAHandler(db: QueryDatabaseAdapter, state: SnapshotStageSharedState): StageHandler {
  return async (ctx) => {
    const snap = await db.getAsync<{ id: string }>(
      `SELECT id FROM code_index_snapshot WHERE id = ? AND repository_id = ? AND commit_id = ?`,
      [ctx.snapshotId, ctx.repositoryId, ctx.commitId],
    );
    if (!snap) return { status: 'FAILED', detail: 'snapshot row missing in Stage A' };
    const tag = state.revision.isGitRepo ? 'git' : 'workspace';
    return { status: 'OK', detail: `${tag}:${state.revision.commitSha.slice(0, 12)}` };
  };
}

async function upsertSourceFileRevision(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext, f: LegacyFileRow,
): Promise<string> {
  const rel = f.relative_path.replaceAll('\\', '/');
  const prev = await db.getAsync<{ id: string }>(
    `SELECT id FROM source_file_revision WHERE commit_id = ? AND relative_path = ?`, [ctx.commitId, rel],
  );
  if (prev) return prev.id;
  const sfrId = randomUUID();
  await db.runAsync(
    `INSERT INTO source_file_revision (id, project_id, repository_id, commit_id, relative_path, content_hash, language, line_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [sfrId, ctx.projectId, ctx.repositoryId, ctx.commitId, rel, f.content_hash || 'unknown', f.language || null, Math.max(0, f.line_count ?? 0)],
  );
  return sfrId;
}

/** Stage B — Project F2 files into source_file_revision (idempotent per commit+path). */
export function createStageBHandler(db: QueryDatabaseAdapter, state: SnapshotStageSharedState): StageHandler {
  return async (ctx) => {
    const rows = await db.allAsync<LegacyFileRow>(
      `SELECT id, relative_path, content_hash, language, line_count FROM files WHERE project_id = ? ORDER BY relative_path`,
      [ctx.projectId],
    );
    for (const f of rows) {
      state.sfrByFileId.set(f.id, await upsertSourceFileRevision(db, ctx, f));
    }
    return { status: 'OK', detail: `${rows.length} files` };
  };
}

async function insertCodeModule(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext,
  m: { name: string; root_path: string; language: string | null; description: string | null },
): Promise<string> {
  const id = randomUUID();
  await db.runAsync(
    `INSERT INTO code_module (id, project_id, snapshot_id, name, root_path, language, description) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, ctx.projectId, ctx.snapshotId, m.name, m.root_path || '.', m.language, m.description],
  );
  return id;
}

/** Stage C — Project F2 modules into code_module (always ensures a default module). */
export function createStageCHandler(db: QueryDatabaseAdapter, state: SnapshotStageSharedState): StageHandler {
  return async (ctx) => {
    const rows = await db.allAsync<{ name: string; root_path: string; language: string | null; description: string | null }>(
      `SELECT name, root_path, language, description FROM modules WHERE project_id = ? ORDER BY name`, [ctx.projectId],
    );
    for (const m of rows) {
      const id = await insertCodeModule(db, ctx, m);
      state.moduleByName.set(m.name, id);
      if (!state.defaultModuleId) state.defaultModuleId = id;
    }
    if (!state.defaultModuleId) {
      const rootId = await insertCodeModule(db, ctx, {
        name: 'root', root_path: '.', language: state.languages[0] ?? null, description: 'Default workspace module',
      });
      state.moduleByName.set('root', rootId);
      state.defaultModuleId = rootId;
    }
    return { status: 'OK', detail: `${state.moduleByName.size} modules` };
  };
}

async function insertSymbolAndDefOccurrence(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext, state: SnapshotStageSharedState, s: LegacySymbolRow,
): Promise<string> {
  const symId = randomUUID();
  const sfrId = state.sfrByFileId.get(s.file_id) ?? null;
  const modId = (s.module ? state.moduleByName.get(s.module) : undefined) ?? state.defaultModuleId;
  const start = Math.max(0, s.start_line ?? 0);
  const end = Math.max(start, s.end_line ?? start);
  await db.runAsync(
    `INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, parent_id, module_id, name, kind, signature, start_line, end_line, doc_comment)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    [symId, ctx.projectId, ctx.snapshotId, sfrId, modId, s.name, s.kind, s.signature, start, end, s.doc_comment],
  );
  if (sfrId) {
    await db.runAsync(
      `INSERT INTO symbol_occurrence (id, project_id, snapshot_id, symbol_id, sfr_id, kind, line, col, confidence)
       VALUES (?, ?, ?, ?, ?, 'DEF', ?, 0, 1.0)`,
      [randomUUID(), ctx.projectId, ctx.snapshotId, symId, sfrId, start],
    );
  }
  return symId;
}

async function linkSymbolParents(
  db: QueryDatabaseAdapter, rows: LegacySymbolRow[], symMap: Map<number, string>, byFileName: Map<string, string>,
): Promise<void> {
  for (const s of rows) {
    if (!s.parent_symbol) continue;
    const symId = symMap.get(s.id);
    const parentId = byFileName.get(`${s.file_id}:${s.parent_symbol}`);
    if (symId && parentId && parentId !== symId) {
      await db.runAsync(`UPDATE code_symbol SET parent_id = ? WHERE id = ?`, [parentId, symId]);
    }
  }
}

/** Stage D — Project F2 symbols into code_symbol + symbol_occurrence(DEF). */
export function createStageDHandler(db: QueryDatabaseAdapter, state: SnapshotStageSharedState): StageHandler {
  return async (ctx) => {
    const rows = await db.allAsync<LegacySymbolRow>(
      `SELECT s.id, s.file_id, s.name, s.kind, s.signature, s.start_line, s.end_line, s.parent_symbol, s.doc_comment, f.module
       FROM symbols s JOIN files f ON f.id = s.file_id WHERE s.project_id = ? ORDER BY s.file_id, s.start_line`,
      [ctx.projectId],
    );
    const byFileName = new Map<string, string>();
    for (const s of rows) {
      const symId = await insertSymbolAndDefOccurrence(db, ctx, state, s);
      state.symbolIdMap.set(s.id, symId);
      if (!state.symbolByName.has(s.name)) state.symbolByName.set(s.name, symId);
      byFileName.set(`${s.file_id}:${s.name}`, symId);
    }
    await linkSymbolParents(db, rows, state.symbolIdMap, byFileName);
    return { status: 'OK', detail: `${rows.length} symbols` };
  };
}
