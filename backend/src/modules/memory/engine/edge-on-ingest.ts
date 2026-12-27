/**
 * SA4E-91 — Edge-on-Ingest: extracts graph edges when KB entries are ingested.
 * Pattern-matches content for entity references (ticket keys, file paths, class names) and
 * creates DISCUSSES / REFERENCES / BELONGS_TO edges. SA4E-471: the strategies live in
 * edge-strategies.ts, models in models/EdgeTypes.ts, writes/lifecycle in ../doc-graph.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { EdgeLifecycle } from '../doc-graph/EdgeLifecycle.js';
import type { IngestEdgeContext } from './models/EdgeTypes.js';
export type { IngestEdgeContext, IngestGraphEdge, IngestEdgeStrategy, NodeInfo } from './models/EdgeTypes.js';
export { extractIngestEdges, TicketRefStrategy, FilePathRefStrategy, ClassNameRefStrategy, BelongsToStrategy } from './edge-strategies.js';
/**
 * Create / refresh the edges of a KB entry after ingest or update (idempotent).
 * @returns Number of edges created.
 */
export async function extractAndInsertIngestEdges(adapter: DatabaseAdapter, ctx: IngestEdgeContext): Promise<number> {
  return (await new EdgeLifecycle(adapter).refreshEntry(ctx)).inserted;
}

