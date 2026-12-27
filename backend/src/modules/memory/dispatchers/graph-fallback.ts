/**
 * SA4E-89 — Graph Fallback for mem_search.
 * When BM25/vector search returns 0 results AND query matches Pega patterns,
 * auto-fallback to kb_graph_query (label match) + expand neighbors.
 * Transparent to caller — results flagged with source: "graph_fallback".
 */

import type { GraphService } from '../../kb-graph/service/index.js';
import type { GraphNode } from '../../kb-graph/service/constants.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getNodesByEntryIds } from '../../kb-graph/service/graph-scope-queries.js';
import { getDbAdapter } from '../../../admin/db/core.js';
import pino from 'pino';

const logger = pino({ name: 'graph-fallback' });

/** Patterns indicating a query targets Pega rule knowledge. */
const PEGA_PATTERNS: RegExp[] = [
  /Rule-Obj-/i,
  /Work-/,
  /Data-/,
  /^[A-Z][a-z]+[A-Z]/,   // PascalCase (Activity/Flow names)
  /pega/i,
  /\.py[A-Z]/,            // Pega property pattern (.pyLabel, .pyID)
];

/** Result shape returned by graph fallback — compatible with search output. */
export interface GraphFallbackResult {
  id: string;
  content: string;
  summary: string;
  type: string;
  source: string;
  tags: string;
  score: number;
  created_at: string;
}

/**
 * Detect if query likely targets Pega rule knowledge.
 * Used to gate graph fallback — avoids unnecessary graph queries for general searches.
 */
export function isPegaQuery(query: string): boolean {
  return PEGA_PATTERNS.some(p => p.test(query));
}

/**
 * Infer graph node type from query string for narrower graph search.
 * Graph types are derived from kind via graphTypeForKind: for Pega the type is
 * the pxObjClass (minus 'Rule-') uppercased, e.g. Rule-Obj-Flow → RULE_OBJ_FLOW.
 * Returns undefined if type cannot be inferred (search all types).
 */
export function inferNodeType(query: string): string | undefined {
  if (/Rule-Obj-Activity/i.test(query)) return 'RULE_OBJ_ACTIVITY';
  if (/Rule-Obj-FlowAction/i.test(query)) return 'RULE_OBJ_FLOWACTION';
  if (/Rule-Obj-Flow/i.test(query)) return 'RULE_OBJ_FLOW';
  if (/Rule-Declare-DecisionTable/i.test(query)) return 'RULE_DECLARE_DECISIONTABLE';
  if (/Work-|Data-/i.test(query)) return 'CLASS';
  if (/\.py[A-Z]/i.test(query)) return 'RULE_OBJ_PROPERTY';
  return undefined;
}

/** Convert a GraphNode to the fallback result format. */
export function graphNodeToResult(node: GraphNode): GraphFallbackResult {
  return {
    id: node.id,
    content: `[Graph Node] ${node.label} (${node.type})`,
    summary: node.label,
    type: node.type || 'CODE_ENTITY',
    source: 'graph_fallback',
    tags: `pega,graph,${node.type.toLowerCase()}`,
    score: 0.5,
    created_at: new Date().toISOString(),
  };
}

/**
 * Execute graph fallback: search nodes by label, expand 1-hop neighbors.
 * SA4E-461 FIX-461-03 (SEC-461-03): projectId is REQUIRED and threaded into the
 * graph search + neighbour expansion (id-batched, project-scoped) — no global scan.
 * @param db - optional adapter seam for tests; defaults to the unified adapter
 *   (getDbAdapter() singleton — the same DB GraphService reads, per SA4E-49).
 * @returns Formatted results or empty array if graph service unavailable.
 */
export async function executeGraphFallback(
  query: string,
  limit: number,
  projectId: string,
  db?: DatabaseAdapter,
): Promise<GraphFallbackResult[]> {
  const graphService = getGraphService();
  if (!graphService) {
    logger.debug('Graph service unavailable — skipping fallback');
    return [];
  }

  try {
    const type = inferNodeType(query);
    const nodes = await graphService.searchNodes(query, type, undefined, limit, projectId);
    if (nodes.length === 0) return [];

    // Expand 1-hop neighbors for richer context
    const nodeIds = nodes.map(n => n.id);
    const edges = await graphService.getEdgesForNodeIds(nodeIds, 50);
    const neighborIds = extractNeighborIds(edges, nodeIds);
    const neighbors = await fetchNeighborNodes(db ?? getDbAdapter(), neighborIds, projectId);

    // Combine: direct matches + neighbors (deduped)
    const seen = new Set(nodeIds);
    const results = nodes.map(graphNodeToResult);

    for (const neighbor of neighbors) {
      if (!seen.has(neighbor.id)) {
        seen.add(neighbor.id);
        const result = graphNodeToResult(neighbor);
        result.score = 0.3; // Neighbors score lower than direct matches
        results.push(result);
      }
    }

    logger.info({ query, directHits: nodes.length, neighbors: neighbors.length },
      'Graph fallback returned results');
    return results;
  } catch (err: any) {
    logger.warn({ err: err.message, query }, 'Graph fallback failed (non-fatal)');
    return [];
  }
}

/** Extract unique neighbor entry_ids not already in the direct hit set. */
function extractNeighborIds(
  edges: Array<{ source: string; target: string }>,
  directIds: string[],
): string[] {
  const directSet = new Set(directIds);
  const neighborSet = new Set<string>();
  for (const edge of edges) {
    if (!directSet.has(edge.source)) neighborSet.add(edge.source);
    if (!directSet.has(edge.target)) neighborSet.add(edge.target);
  }
  return Array.from(neighborSet).slice(0, 20);
}

/**
 * Fetch neighbor nodes by their entry_ids — project-scoped + id-batched
 * (SA4E-461 FIX-461-03). Replaces the old global `searchNodes` scan that leaked
 * cross-tenant nodes and returned arbitrary rows. Foreign-project neighbours do
 * not resolve => excluded (fail-closed), consistent with edge filtering.
 */
async function fetchNeighborNodes(
  db: DatabaseAdapter,
  neighborIds: string[],
  projectId: string,
): Promise<GraphNode[]> {
  if (neighborIds.length === 0) return [];
  return getNodesByEntryIds(db, neighborIds, projectId, neighborIds.length);
}

/** Retrieve GraphService from globalThis (set by KBGraphModule on init). */
function getGraphService(): GraphService | null {
  return (globalThis as any).__sqliteGraphService ?? null;
}
