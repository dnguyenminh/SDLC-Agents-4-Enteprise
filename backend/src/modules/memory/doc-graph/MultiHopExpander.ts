/**
 * SA4E-471 AC-E.4/E.7 — multi-hop expansion over knowledge_graph_edges (undirected relatedness).
 * Breadth-first, depth from kbRag.docGraphMaxDepth (hard ceiling 3), node cap kbRag.docGraphNodeCap
 * (a cut logs a warning and sets `truncated`). Neighbours are restricted to the caller's project, so the
 * expansion cannot leak entries of another project; the fusion stage re-applies scope/hold filters.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import { EdgeRowSchema, type ExpandResult, type Neighbor } from './models/DocGraphTypes.js';
const logger = pino({ name: 'kb-doc-graph' });
/** Hard ceiling of the hop depth, regardless of configuration. */
export const DOC_GRAPH_DEPTH_CEILING = 3;
/** Options override (tests); defaults come from kbRag. */
export interface ExpandOptions { readonly depth?: number; readonly nodeCap?: number }
/** Edges touching any frontier node, as [fromFrontier, other, weight] triples. */
async function frontierEdges(db: DatabaseAdapter, frontier: readonly number[]): Promise<{ from: number; other: number; weight: number }[]> {
  const marks = frontier.map(() => '?').join(',');
  const rows = await db.allAsync(
    `SELECT source_id, target_id, weight FROM knowledge_graph_edges WHERE source_id IN (${marks}) OR target_id IN (${marks})`, [...frontier, ...frontier]);
  const known = new Set(frontier);
  return rows.map((r) => EdgeRowSchema.parse(r)).map((r) => (known.has(r.source_id)
    ? { from: r.source_id, other: r.target_id, weight: r.weight } : { from: r.target_id, other: r.source_id, weight: r.weight }));
}
/** Keep only candidates that are live entries of the project. */
async function inProject(db: DatabaseAdapter, ids: readonly number[], projectId: string): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await db.allAsync<{ id: number }>(
    `SELECT id FROM knowledge_entries WHERE archived = 0 AND project_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [projectId, ...ids]);
  return new Set(rows.map((r) => Number(r.id)));
}
/** Mutable state of one expansion. */
interface Walk { readonly visited: Set<number>; readonly neighbors: Neighbor[]; truncated: boolean; readonly seeds: number; readonly cap: number }
/** One BFS level: returns the next frontier (the newly reached in-project nodes). */
async function walkHop(db: DatabaseAdapter, frontier: readonly number[], hop: number, projectId: string, w: Walk): Promise<number[]> {
  const edges = (await frontierEdges(db, frontier)).filter((e) => !w.visited.has(e.other)).sort((a, b) => b.weight - a.weight);
  const ok = await inProject(db, [...new Set(edges.map((e) => e.other))], projectId);
  const next: number[] = [];
  for (const e of edges) {
    if (!ok.has(e.other) || w.visited.has(e.other)) continue;
    if (w.visited.size - w.seeds >= w.cap) { w.truncated = true; break; }
    w.visited.add(e.other);
    w.neighbors.push({ entryId: e.other, hop, weight: e.weight });
    next.push(e.other);
  }
  return next;
}
/** Neighbours of the seeds up to `depth` hops, strongest edge first inside a hop. */
export async function expandDocGraph(
  db: DatabaseAdapter, seedIds: readonly number[], projectId: string, options: ExpandOptions = {},
): Promise<ExpandResult> {
  const k = getKbRag();
  const depth = Math.min(Math.max(options.depth ?? k.docGraphMaxDepth, 1), DOC_GRAPH_DEPTH_CEILING);
  const w: Walk = { visited: new Set(seedIds), neighbors: [], truncated: false, seeds: seedIds.length, cap: options.nodeCap ?? k.docGraphNodeCap };
  let frontier = [...seedIds];
  let reached = 0;
  for (let hop = 1; hop <= depth && frontier.length > 0 && !w.truncated; hop++) {
    frontier = await walkHop(db, frontier, hop, projectId, w);
    if (frontier.length > 0) reached = hop;
  }
  if (w.truncated) logger.warn({ cap: w.cap, seeds: w.seeds, visited: w.visited.size }, '[kb-doc-graph] node cap reached, expansion cut');
  return { neighbors: w.neighbors, depthReached: reached, nodesVisited: w.visited.size, truncated: w.truncated };
}