/**
 * SA4E-461 (C7 security lot) — project-scoped graph query helpers.
 *
 * Pure functions over the injected adapter (pattern: graph-queries.ts).
 * graph_edges has NO project_id column (schema-ddl.ts:165-172), so edge
 * isolation is enforced POST-FETCH via batched node project resolution.
 * Split out of graph-queries.ts to respect the 200-line file budget
 * (TDD v2.2 §5.3: "tách ... trong cùng package").
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { GraphNode } from './constants.js';
import { rowToNode } from './nodes.js';

/** Edge view shape shared with getEdgesForNodeIds (graph-queries.ts). */
export interface GraphEdgeView {
  source: string; target: string; weight: number; type: string;
}

/**
 * FIX-461-03 (SEC-461-03): fetch nodes BY ENTRY_ID within ONE project.
 * Replaces the old global scan in the graph fallback (isolation + correctness).
 * Fail-closed: empty ids or missing projectId => [] (TDD §5.6.3 point 3).
 */
export async function getNodesByEntryIds(
  db: DatabaseAdapter, entryIds: string[], projectId: string, limit = 20,
): Promise<GraphNode[]> {
  if (entryIds.length === 0 || !projectId) return [];
  const placeholders = entryIds.map(() => '?').join(',');
  const rows = await db.allAsync<any>(
    `SELECT * FROM graph_nodes WHERE project_id = ? AND entry_id IN (${placeholders}) LIMIT ?`,
    [projectId, ...entryIds, limit],
  );
  return rows.map(rowToNode);
}

/**
 * FIX-461-01 point 6 (SEC-461-01): keep only edges whose BOTH endpoints belong
 * to projectId. Counterpart endpoints are resolved with ONE batched,
 * parameterised lookup (pattern: getEdgesForNodeIds, graph-queries.ts:47-52).
 * Cross-project edges (incl. CROSS_TENANT from crossSync) are dropped.
 */
export async function edgesWithinProject(
  db: DatabaseAdapter, edges: GraphEdgeView[], projectId: string,
): Promise<GraphEdgeView[]> {
  if (edges.length === 0 || !projectId) return [];
  const ids = Array.from(new Set(edges.flatMap(e => [e.source, e.target])));
  const placeholders = ids.map(() => '?').join(',');
  const rows = await db.allAsync<{ entry_id: string }>(
    `SELECT entry_id FROM graph_nodes WHERE project_id = ? AND entry_id IN (${placeholders})`,
    [projectId, ...ids],
  );
  const members = new Set(rows.map(r => r.entry_id));
  return edges.filter(e => members.has(e.source) && members.has(e.target));
}
