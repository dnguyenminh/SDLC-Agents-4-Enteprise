/**
 * SA4E-414 / SA4E-419 — Real Snapshot Pipeline stages E..J.
 * Stage E (manifest probe) → F (per-lang relationships) → G (reconcile)
 * → H (AST chunk + EmbeddingService embed) → I (validate) → J (publish hook + ref state).
 */

import { randomUUID } from 'node:crypto';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { EngineEmbedder } from '../chunking/async-embedder.js';
import { embedSnapshotChunks } from '../chunking/embedding-pipeline.js';
import { safeWorkspaceLoader } from './snapshot-workspace-loader.js';
import type { PipelineStageContext, StageHandler } from './pipeline-types.js';
import type { SnapshotStageSharedState } from './snapshot-stages-core.js';
import { isRelationshipKind } from '../graph/relationship-kinds.js';

export { createStageEHandlers } from './snapshot-manifest-probe.js';

type V6RelKind = 'CALLS' | 'IMPORTS' | 'INHERITS' | 'USES';

function mapRelKind(kind: string): V6RelKind | null {
  const k = kind.toLowerCase();
  if (k === 'calls') return 'CALLS';
  if (k === 'imports') return 'IMPORTS';
  if (k === 'inherits' || k === 'implements' || k === 'extends') return 'INHERITS';
  if (k === 'uses' || k === 'decorates') return 'USES';
  // SA4E-454: the V6 snapshot model only has 4 buckets. Every other canonical
  // kind (references, dml, soql, trigger-on, wire, apex-import) is a dependency
  // edge and maps to USES so it is not silently dropped from the snapshot.
  // The original kind is kept in the relationship_evidence excerpt.
  if (isRelationshipKind(k)) return 'USES';
  return null;
}

async function insertRelWithEvidence(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext,
  fromId: string, toId: string | null, kind: V6RelKind,
  confidence: number, evidenceKind: string, excerpt: string,
): Promise<void> {
  const relId = randomUUID();
  await db.runAsync(
    `INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [relId, ctx.projectId, ctx.snapshotId, fromId, toId, kind, confidence],
  );
  await db.runAsync(
    `INSERT INTO relationship_evidence (id, project_id, snapshot_id, relationship_id, occurrence_id, evidence_kind, excerpt)
     VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    [randomUUID(), ctx.projectId, ctx.snapshotId, relId, evidenceKind, excerpt],
  );
}

function resolveRelTarget(
  state: SnapshotStageSharedState, fromId: string, targetSymbolId: number | null, targetSymbol: string,
): { toId: string | null; proven: boolean } {
  const direct = targetSymbolId ? state.symbolIdMap.get(targetSymbolId) ?? null : null;
  if (direct) return { toId: direct, proven: true };
  const guess = state.symbolByName.get(targetSymbol) ?? null;
  return { toId: guess !== fromId ? guess : null, proven: false };
}

async function projectLegacyRelationships(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext, state: SnapshotStageSharedState, lang: string,
): Promise<number> {
  const rels = await db.allAsync<{
    source_symbol_id: number; target_symbol: string; target_symbol_id: number | null; kind: string; file_path: string; line: number;
  }>(
    `SELECT r.source_symbol_id, r.target_symbol, r.target_symbol_id, r.kind, r.file_path, r.line
     FROM relationships r JOIN symbols s ON s.id = r.source_symbol_id JOIN files f ON f.id = s.file_id
     WHERE s.project_id = ? AND f.language = ?`,
    [ctx.projectId, lang],
  );
  let count = 0;
  for (const r of rels) {
    const fromId = state.symbolIdMap.get(r.source_symbol_id);
    const kind = mapRelKind(r.kind);
    if (!fromId || !kind) continue;
    const { toId, proven } = resolveRelTarget(state, fromId, r.target_symbol_id, r.target_symbol);
    await insertRelWithEvidence(db, ctx, fromId, toId, kind, proven ? 1.0 : 0.7, proven ? 'PROVEN' : 'HEURISTIC', `${r.kind} ${r.target_symbol} @ ${r.file_path}:${r.line}`);
    count++;
  }
  return count;
}

async function projectGraphEdges(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext, state: SnapshotStageSharedState, langSymIds: Set<number>,
): Promise<number> {
  let rows: Array<{ source: string; target: string; rel_type: string; weight: number }> = [];
  try {
    rows = await db.allAsync(`SELECT source, target, rel_type, weight FROM graph_edges WHERE source LIKE 'code:%' AND target LIKE 'code:%'`);
  } catch { return 0; }
  let count = 0;
  for (const e of rows) {
    const srcNum = Number(e.source.slice(5));
    const dstNum = Number(e.target.slice(5));
    if (!langSymIds.has(srcNum)) continue;
    const fromId = state.symbolIdMap.get(srcNum);
    const toId = state.symbolIdMap.get(dstNum) ?? null;
    const kind = mapRelKind(e.rel_type);
    if (!fromId || !toId || !kind) continue;
    await insertRelWithEvidence(db, ctx, fromId, toId, kind, Math.min(1, Math.max(0, e.weight ?? 0.7)), 'PROVEN', `${e.rel_type} graph_edge`);
    count++;
  }
  return count;
}

/** Stage F — Per-language semantic relationships → symbol_relationship + relationship_evidence. */
export function createStageFHandlers(
  db: QueryDatabaseAdapter, state: SnapshotStageSharedState,
): Record<string, StageHandler> {
  const handlers: Record<string, StageHandler> = {};
  for (const lang of state.languages) {
    handlers[lang] = async (ctx) => {
      const langSyms = await db.allAsync<{ id: number }>(
        `SELECT s.id FROM symbols s JOIN files f ON f.id = s.file_id WHERE s.project_id = ? AND f.language = ?`,
        [ctx.projectId, lang],
      );
      const a = await projectLegacyRelationships(db, ctx, state, lang);
      const b = await projectGraphEdges(db, ctx, state, new Set(langSyms.map((s) => s.id)));
      return { status: 'OK', detail: `${a + b} rels` };
    };
  }
  return handlers;
}

/** Stage G — Deduplicate symbol_relationship edges within the snapshot. */
export function createStageGHandler(db: QueryDatabaseAdapter): StageHandler {
  return async (ctx) => {
    const rows = await db.allAsync<{ id: string; from_symbol_id: string; to_symbol_id: string | null; kind: string }>(
      `SELECT id, from_symbol_id, to_symbol_id, kind FROM symbol_relationship
       WHERE snapshot_id = ? ORDER BY COALESCE(confidence, 0) DESC, id`,
      [ctx.snapshotId],
    );
    const seen = new Set<string>();
    let removed = 0;
    for (const r of rows) {
      const key = `${r.from_symbol_id}|${r.to_symbol_id ?? ''}|${r.kind}`;
      if (!seen.has(key)) { seen.add(key); continue; }
      await db.runAsync(`DELETE FROM relationship_evidence WHERE relationship_id = ?`, [r.id]);
      await db.runAsync(`DELETE FROM symbol_relationship WHERE id = ?`, [r.id]);
      removed++;
    }
    return { status: 'OK', detail: `deduped=${removed}` };
  };
}

/** Stage H — Real AST chunking (code_chunk + FTS5) + EmbeddingService vectors. */
export function createStageHHandler(
  db: QueryDatabaseAdapter, state: SnapshotStageSharedState, embedder: EngineEmbedder,
): StageHandler {
  return async (ctx) => {
    const model = await embedder.probeModelConfig();
    const stats = await embedSnapshotChunks(
      db, ctx.snapshotId, ctx.projectId, model, embedder.embedFn, safeWorkspaceLoader(state.workspace),
    );
    return { status: 'OK', detail: `chunks=${stats.chunksAvailable},embedded=${stats.embeddedCount}` };
  };
}

/** Stage I — Validate snapshot counts & invariants before publication. */
export function createStageIHandler(db: QueryDatabaseAdapter): StageHandler {
  return async (ctx) => {
    const sym = Number((await db.getAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM code_symbol WHERE snapshot_id = ?`, [ctx.snapshotId]))?.c ?? 0);
    const chk = Number((await db.getAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM code_chunk WHERE snapshot_id = ?`, [ctx.snapshotId]))?.c ?? 0);
    const emb = Number((await db.getAsync<{ c: number }>(
      `SELECT COUNT(*) AS c FROM code_embedding e JOIN embedding_set s ON s.id = e.embedding_set_id WHERE s.code_index_snapshot_id = ?`,
      [ctx.snapshotId],
    ))?.c ?? 0);
    if (sym > 0 && chk === 0) return { status: 'FAILED', detail: 'symbols indexed without chunks' };
    if (chk > 0 && emb !== chk) return { status: 'FAILED', detail: `embedding count ${emb} != chunks ${chk}` };
    return { status: 'OK', detail: `symbols=${sym},chunks=${chk},embeddings=${emb}` };
  };
}

/** Stage J hook — Pre-publish ownership verification before orchestrator flips READY. */
export function createStageJHandler(db: QueryDatabaseAdapter): StageHandler {
  return async (ctx) => {
    const row = await db.getAsync<{ status: string }>(
      `SELECT status FROM code_index_snapshot WHERE id = ? AND repository_id = ? AND commit_id = ?`,
      [ctx.snapshotId, ctx.repositoryId, ctx.commitId],
    );
    if (row?.status !== 'BUILDING') return { status: 'FAILED', detail: `unexpected status ${row?.status ?? 'missing'}` };
    return { status: 'OK' };
  };
}
