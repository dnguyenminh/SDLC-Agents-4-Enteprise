/** SA4E-471 — models of the KB doc-graph (backfill, lifecycle, multi-hop). */
import { z } from 'zod';
/** Relations produced by ingest-time extraction; a refresh deletes only these (SUPERSEDES etc. stay). */
export const EXTRACTED_RELATIONS = ['DISCUSSES', 'REFERENCES', 'BELONGS_TO', 'reference'] as const;
/** Outcome of refreshing the edges of one entry. */
export interface EdgeRefreshResult {
  readonly deleted: number;
  readonly inserted: number;
  readonly byStrategy: Readonly<Record<string, number>>;
}
/** Outcome of a backfill run (plan = dry run, apply = writes). */
export interface BackfillReport {
  readonly mode: 'plan' | 'apply';
  readonly entriesScanned: number;
  readonly edgesFound: number;
  /** Edges not present yet (what apply would insert). */
  readonly edgesNew: number;
  readonly edgesInserted: number;
  readonly byStrategy: Readonly<Record<string, number>>;
  readonly durationMs: number;
}
/** One undirected neighbour reached by the expander. */
export interface Neighbor { readonly entryId: number; readonly hop: number; readonly weight: number }
/** Result of a multi-hop expansion. */
export interface ExpandResult {
  readonly neighbors: readonly Neighbor[];
  readonly depthReached: number;
  readonly nodesVisited: number;
  /** true when the node cap cut the expansion (a warning is logged). */
  readonly truncated: boolean;
}
/** Row of knowledge_graph_edges as read by the expander. */
export const EdgeRowSchema = z.object({
  source_id: z.coerce.number(), target_id: z.coerce.number(), weight: z.coerce.number(),
});
export type EdgeRow = z.infer<typeof EdgeRowSchema>;
