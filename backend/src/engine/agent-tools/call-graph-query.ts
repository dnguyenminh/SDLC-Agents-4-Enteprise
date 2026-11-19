/**
 * SA4E-420 — One-hop call-graph query for query_call_graph.
 * CALLERS/CALLEES follow CALLS edges only; IMPLEMENTATIONS follows INHERITS
 * (from = child). Each neighbour appears once (multiple evidence rows or
 * edge kinds never multiply rows), order is stable, and the node count is capped.
 */
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { EvidenceKind } from '../retrieval/retrieval-types.js';

/** Max neighbours returned per query (FR-RET-03 node cap). */
export const MAX_GRAPH_NODES = 50;

export type GraphDirection = 'CALLERS' | 'CALLEES' | 'IMPLEMENTATIONS';

export interface GraphNode { id: string; name: string; kind: string; evidence: EvidenceKind; relId: string }

interface Shape { neighbour: string; anchor: string; edgeKind: string }

const SHAPES: Record<GraphDirection, Shape> = {
  CALLERS: { neighbour: 'r.from_symbol_id', anchor: 'r.to_symbol_id', edgeKind: 'CALLS' },
  CALLEES: { neighbour: 'r.to_symbol_id', anchor: 'r.from_symbol_id', edgeKind: 'CALLS' },
  // INHERITS(from = child, to = parent): the inheritors are the `from` side.
  IMPLEMENTATIONS: { neighbour: 'r.from_symbol_id', anchor: 'r.to_symbol_id', edgeKind: 'INHERITS' },
};

/** @returns up to MAX_GRAPH_NODES neighbours and whether more existed. */
export async function queryNeighbours(
  db: QueryDatabaseAdapter, snapshotId: string, symbolId: string, direction: GraphDirection,
): Promise<{ nodes: GraphNode[]; truncated: boolean }> {
  const s = SHAPES[direction];
  const rows = await db.allAsync<any>(
    `SELECT ${s.neighbour} AS id, sym.name AS name, sym.kind AS sym_kind, MIN(r.id) AS rel_id,
            MAX(CASE WHEN ev.id IS NOT NULL THEN 1 ELSE 0 END) AS proven
     FROM symbol_relationship r
     LEFT JOIN relationship_evidence ev ON ev.relationship_id = r.id AND ev.evidence_kind = 'PROVEN'
     LEFT JOIN code_symbol sym ON sym.id = ${s.neighbour}
     WHERE r.snapshot_id = ? AND ${s.anchor} = ? AND r.kind = ? AND ${s.neighbour} IS NOT NULL
     GROUP BY ${s.neighbour}, sym.name, sym.kind ORDER BY ${s.neighbour} LIMIT ?`,
    [snapshotId, symbolId, s.edgeKind, MAX_GRAPH_NODES + 1],
  );
  const nodes = rows.slice(0, MAX_GRAPH_NODES).map((r) => ({
    id: r.id, name: r.name ?? r.id, kind: r.sym_kind ?? s.edgeKind,
    evidence: (r.proven ? 'direct' : 'inferred') as EvidenceKind, relId: r.rel_id,
  }));
  return { nodes, truncated: rows.length > MAX_GRAPH_NODES };
}
