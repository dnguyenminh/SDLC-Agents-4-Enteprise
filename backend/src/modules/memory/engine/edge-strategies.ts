/**
 * SA4E-91 — ingest-edge extraction strategies (Strategy pattern), moved out of edge-on-ingest.ts
 * (200-line gate). SA4E-471: every edge carries its strategy name and the matched evidence text.
 */
import type { IngestEdgeContext, IngestEdgeStrategy, IngestGraphEdge, NodeInfo } from './models/EdgeTypes.js';
const TICKET_KEY_PATTERN = /\b([A-Z][A-Z0-9]+-\d+)\b/g;
const FILE_PATH_PATTERN = /(?:^|\s)([\w./-]+\.\w{1,5})\b/g;
const PASCAL_CASE_PATTERN = /\b([A-Z][a-z]+(?:[A-Z][a-z]+){1,})\b/g;
/** Does the node mention the needle in its content, source or tags? */
function mentions(n: NodeInfo, needle: string): boolean {
  return n.content.includes(needle) || Boolean(n.source?.includes(needle)) || Boolean(n.tags?.includes(needle));
}
/** Shared body of the three "reference" strategies: unique matches -> first mentioning node. */
function referenceEdges(
  ctx: IngestEdgeContext, nodes: NodeInfo[], pattern: RegExp,
  label: string, weight: number, strategy: string,
): IngestGraphEdge[] {
  const found = new Set([...ctx.content.matchAll(pattern)].map((m) => m[1].trim()));
  const edges: IngestGraphEdge[] = [];
  for (const needle of found) {
    const hit = nodes.find((n) => mentions(n, needle));
    if (hit && hit.id !== ctx.entryId) {
      edges.push({ sourceId: ctx.entryId, targetId: hit.id, label, weight, strategy, evidence: needle });
    }
  }
  return edges;
}
/** Extracts DISCUSSES edges from ticket key references (e.g. SA4E-91). */
export class TicketRefStrategy implements IngestEdgeStrategy {
  extract(ctx: IngestEdgeContext, nodes: NodeInfo[]): IngestGraphEdge[] {
    return referenceEdges(ctx, nodes, TICKET_KEY_PATTERN, 'DISCUSSES', 0.5, 'ticket-ref');
  }
}
/** Extracts REFERENCES edges from file path references. */
export class FilePathRefStrategy implements IngestEdgeStrategy {
  extract(ctx: IngestEdgeContext, nodes: NodeInfo[]): IngestGraphEdge[] {
    return referenceEdges(ctx, nodes, FILE_PATH_PATTERN, 'REFERENCES', 0.6, 'file-path-ref');
  }
}
/** Extracts REFERENCES edges from PascalCase class/type name mentions. */
export class ClassNameRefStrategy implements IngestEdgeStrategy {
  extract(ctx: IngestEdgeContext, nodes: NodeInfo[]): IngestGraphEdge[] {
    return referenceEdges(ctx, nodes, PASCAL_CASE_PATTERN, 'REFERENCES', 0.6, 'class-name-ref');
  }
}
/** Extracts BELONGS_TO edge from source field (links entry to its origin file node). */
export class BelongsToStrategy implements IngestEdgeStrategy {
  extract(ctx: IngestEdgeContext, nodes: NodeInfo[]): IngestGraphEdge[] {
    if (!ctx.source) return [];
    const hit = nodes.find((n) => n.source === ctx.source || mentions(n, ctx.source!));
    if (!hit || hit.id === ctx.entryId) return [];
    return [{ sourceId: ctx.entryId, targetId: hit.id, label: 'BELONGS_TO', weight: 0.6, strategy: 'belongs-to', evidence: ctx.source }];
  }
}
/** All ingest-edge strategies (Strategy pattern registry). */
export const INGEST_STRATEGIES: IngestEdgeStrategy[] = [
  new TicketRefStrategy(), new FilePathRefStrategy(), new ClassNameRefStrategy(), new BelongsToStrategy(),
];
/** Extract edges for an ingest context against in-memory nodes (pure, no DB I/O). */
export function extractIngestEdges(ctx: IngestEdgeContext, existingNodes: NodeInfo[]): IngestGraphEdge[] {
  return INGEST_STRATEGIES.flatMap((strategy) => strategy.extract(ctx, existingNodes));
}
