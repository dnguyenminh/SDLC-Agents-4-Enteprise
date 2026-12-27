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
import { rowToNode, getNodeCount } from './nodes.js';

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

/**
 * FIX-461-06 (SEC-461-11): load edges with BOTH endpoints inside projectId —
 * the scoped replacement for the deleted global `loadAllEdges` (analytics.ts).
 * Standard-SQL subquery on both endpoint columns (dual-engine: SQLite + PG);
 * cross-project edges (incl. CROSS_TENANT from crossSync) drop automatically —
 * same semantics as edgesWithinProject. Fail-closed when projectId is absent.
 */
export async function loadEdgesWithinProject(
  db: DatabaseAdapter, projectId: string,
): Promise<Array<{ source: string; target: string; weight: number }>> {
  if (!projectId) return [];
  const rows = await db.allAsync<any>(
    `SELECT e.source, e.target, e.weight FROM graph_edges e
      WHERE e.source IN (SELECT entry_id FROM graph_nodes WHERE project_id = ?)
        AND e.target IN (SELECT entry_id FROM graph_nodes WHERE project_id = ?)`,
    [projectId, projectId],
  );
  return rows.map(r => ({ source: r.source, target: r.target, weight: r.weight }));
}

/**
 * FIX-461-06: project-scoped graph statistics — replaces the deleted global
 * getGraphStats (graph-queries.ts). nodeCount reuses the already-scoped
 * getNodeCount (nodes.ts:99); edgeCount/density via loadEdgesWithinProject;
 * typeDistribution filtered by project_id.
 */
export async function getScopedGraphStats(
  db: DatabaseAdapter, projectId: string,
): Promise<{ nodeCount: number; edgeCount: number; density: number; typeDistribution: Record<string, number> }> {
  if (!projectId) return { nodeCount: 0, edgeCount: 0, density: 0, typeDistribution: {} };
  const nodeCount = await getNodeCount(db, projectId);
  const edges = await loadEdgesWithinProject(db, projectId);
  const edgeCount = edges.length;
  const density = nodeCount > 1
    ? Math.round((edgeCount / (nodeCount * (nodeCount - 1) / 2)) * 100000) / 100000
    : 0;
  const typeRows = await db.allAsync<{ type: string; cnt: number }>(
    'SELECT type, COUNT(*) as cnt FROM graph_nodes WHERE project_id = ? GROUP BY type ORDER BY cnt DESC',
    [projectId],
  );
  const typeDistribution: Record<string, number> = {};
  for (const r of typeRows) typeDistribution[r.type] = r.cnt;
  return { nodeCount, edgeCount, density, typeDistribution };
}
