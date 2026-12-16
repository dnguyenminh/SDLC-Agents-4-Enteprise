/**
 * The row mappers of the KB vector store — SA4E-467 (TDD §5.2).
 *
 * Kept separate from the store so the SQL and the mapping can evolve
 * independently (and so both stay inside the 200-line budget).
 */

import type {
  KnowledgeVectorRow,
  VectorBackendKind,
  VectorProvenanceConfidence,
  VectorProvenanceSource,
  VectorSearchHit,
} from './models.js';

/** The raw DB row shape (the snake_case columns of `knowledge_vectors`). */
export interface StoreRow {
  entry_id: number;
  vector: Buffer | null;
  model: string | null;
  dimensions: number | null;
  content_hash?: string | null;
  source?: string | null;
  backend_kind?: string | null;
  needs_reindex?: boolean | null;
  provenance_source?: string | null;
  provenance_confidence?: string | null;
  type?: string | null;
  summary?: string | null;
  distance?: number | null;
}

/** Map a DB row to the shared row contract. */
export function toKnowledgeVectorRow(row: StoreRow): KnowledgeVectorRow {
  return {
    entryId: Number(row.entry_id),
    vector: row.vector ?? null,
    embeddingLiteral: null,
    model: row.model ?? null,
    dimensions: Number(row.dimensions ?? 0),
    contentHash: String(row.content_hash ?? ''),
    source: row.source ?? null,
    backendKind: (row.backend_kind ?? 'unknown') as VectorBackendKind,
    needsReindex: Boolean(row.needs_reindex),
    provenanceSource: (row.provenance_source ?? null) as VectorProvenanceSource | null,
    provenanceConfidence: (row.provenance_confidence ?? null) as VectorProvenanceConfidence | null,
  };
}

/** Map a DB row to a search hit (the score is the cosine similarity). */
export function toSearchHit(
  row: StoreRow,
  mode: 'ann' | 'exact_scan_fallback',
): VectorSearchHit {
  const distance = row.distance === null || row.distance === undefined ? 0 : Number(row.distance);
  return {
    entryId: Number(row.entry_id),
    score: 1 - distance,
    source: row.source ?? null,
    type: row.type ?? '',
    summary: row.summary ?? '',
    retrievalMode: mode,
  };
}
