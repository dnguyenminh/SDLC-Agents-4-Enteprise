/** SA4E-91 / SA4E-471 — models of ingest-time edge extraction (split out of edge-on-ingest.ts). */
/** Context provided when a KB entry is ingested. */
export interface IngestEdgeContext {
  entryId: number;
  content: string;
  source?: string | null;
  tags?: string;
  type?: string;
  projectId?: string | null;
}
/** An edge to be inserted into knowledge_graph_edges. */
export interface IngestGraphEdge {
  sourceId: number;
  targetId: number;
  /** Canonical relation (DISCUSSES / REFERENCES / BELONGS_TO). */
  label: string;
  weight: number;
  /** The strategy that produced the edge (logged per strategy, AC-E.1). */
  strategy?: string;
  /** The text that matched (used to locate the chunk, AC-E.6). Never logged. */
  evidence?: string;
  /** Chunk of the source / target entry holding the evidence (SA4E-460 chunks; null before). */
  sourceChunkId?: number | null;
  targetChunkId?: number | null;
}
/** Minimal node info for matching references. */
export interface NodeInfo {
  id: number;
  content: string;
  source?: string | null;
  tags?: string;
}
/** Strategy interface for ingest-time edge extraction. */
export interface IngestEdgeStrategy {
  /** Extract edges from the ingest context against existing nodes. */
  extract(ctx: IngestEdgeContext, existingNodes: NodeInfo[]): IngestGraphEdge[];
}
