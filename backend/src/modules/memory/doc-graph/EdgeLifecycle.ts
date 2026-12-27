/**
 * SA4E-471 AC-E.3 — edge lifecycle of a KB entry: ingest creates, update refreshes, delete removes.
 * refresh = delete the entry's previously EXTRACTED outgoing edges + insert the re-extracted ones in
 * ONE transaction (no try/catch inside it: a failure propagates and PostgreSQL rolls back).
 * Edges extracted from other entries that point at this one belong to those entries and are kept;
 * SUPERSEDES and other non-extracted relations are never touched by a refresh.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { extractIngestEdges } from '../engine/edge-strategies.js';
import type { IngestEdgeContext, IngestGraphEdge, NodeInfo } from '../engine/models/EdgeTypes.js';
import { attachChunkIds } from './ChunkLocator.js';
import { insertEdgesIfAbsent } from './EdgeWriter.js';
import { EXTRACTED_RELATIONS, type EdgeRefreshResult } from './models/DocGraphTypes.js';
const logger = pino({ name: 'kb-doc-graph' });
/** Page size of the candidate-node scan (bounded memory per page). */
const NODE_PAGE = 1000;
/** Max extracted edges per entry (TDD §3.6.1): a hub entry cannot flood the graph; the cut is logged. */
export const EDGE_CAP_PER_ENTRY = 50;
/** Count edges per strategy (logged per strategy, AC-E.1). */
export function countByStrategy(edges: readonly IngestGraphEdge[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of edges) out[e.strategy ?? 'unknown'] = (out[e.strategy ?? 'unknown'] ?? 0) + 1;
  return out;
}
/** De-duplicate by (source,target,relation) and apply the per-entry cap (warn on cut). */
export function normalizeEdges(edges: readonly IngestGraphEdge[]): IngestGraphEdge[] {
  const seen = new Set<string>();
  const unique = edges.filter((e) => {
    const k = `${e.sourceId}|${e.targetId}|${e.label}`;
    return seen.has(k) ? false : (seen.add(k), e.sourceId !== e.targetId);
  });
  if (unique.length > EDGE_CAP_PER_ENTRY) {
    logger.warn({ entryId: unique[0].sourceId, found: unique.length, cap: EDGE_CAP_PER_ENTRY }, '[kb-doc-graph] edge cap reached, extra edges dropped');
  }
  return unique.slice(0, EDGE_CAP_PER_ENTRY);
}
/** Extract edges of one entry against every other entry of the same project. */
export async function extractEntryEdges(db: DatabaseAdapter, ctx: IngestEdgeContext): Promise<IngestGraphEdge[]> {
  const where = ctx.projectId ? 'WHERE project_id = ? AND id != ?' : 'WHERE id != ?';
  const base = ctx.projectId ? [ctx.projectId, ctx.entryId] : [ctx.entryId];
  const edges: IngestGraphEdge[] = [];
  for (let offset = 0; ; offset += NODE_PAGE) {
    const nodes = await db.allAsync<NodeInfo>(
      `SELECT id, content, source, tags FROM knowledge_entries ${where} ORDER BY id LIMIT ? OFFSET ?`, [...base, NODE_PAGE, offset]);
    edges.push(...extractIngestEdges(ctx, nodes));
    if (nodes.length < NODE_PAGE) break;
  }
  return normalizeEdges(edges);
}
/** Lifecycle operations bound to one adapter. */
export class EdgeLifecycle {
  constructor(private readonly db: DatabaseAdapter) {}
  /** Ingest (first call) or update (re-call): replace the entry's extracted outgoing edges. */
  async refreshEntry(ctx: IngestEdgeContext): Promise<EdgeRefreshResult> {
    const edges = await attachChunkIds(this.db, await extractEntryEdges(this.db, ctx));
    const marks = EXTRACTED_RELATIONS.map(() => '?').join(',');
    return this.db.transactionAsync(async () => {
      const del = await this.db.runAsync(
        `DELETE FROM knowledge_graph_edges WHERE source_id = ? AND relation IN (${marks})`, [ctx.entryId, ...EXTRACTED_RELATIONS]);
      const inserted = await insertEdgesIfAbsent(this.db, edges);
      return { deleted: del.changes ?? 0, inserted, byStrategy: countByStrategy(edges) };
    });
  }
  /** Delete: remove every edge touching the entry (both directions). Same transaction as the entry delete when nested. */
  async removeEntry(entryId: number): Promise<number> {
    const res = await this.db.runAsync('DELETE FROM knowledge_graph_edges WHERE source_id = ? OR target_id = ?', [entryId, entryId]);
    return res.changes ?? 0;
  }
}

