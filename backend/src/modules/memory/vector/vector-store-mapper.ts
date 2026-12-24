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
import { decodeFloat32Vector, EMBEDDING_DIMENSIONS } from './bytea-to-vector.js';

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

/**
 * An ANN search hit — the shared hit PLUS the two fields the application
 * re-validates per row (defence in depth — TDD §7.3 R-5).
 *
 * The SQL filter already enforces `dimensions = 384 AND model = ?`; the
 * application re-checks both fields on EVERY returned row, so a row that
 * slipped through the filter is skipped and counted, never scored.
 */
export interface AnnSearchHit extends VectorSearchHit {
  readonly model: string | null;
  readonly dimensions: number;
}

/** One candidate of the exact-scan strategy (decoded in the app layer). */
export interface ExactCandidate {
  readonly entryId: number;
  readonly values: Float32Array;
  readonly model: string | null;
  readonly dimensions: number;
  readonly source: string | null;
  readonly type: string;
  readonly summary: string;
}

/**
 * The outcome of decoding one stored bytea (the exact-scan candidate or the
 * reason the row was skipped — TDD §6.2: an undecodable bytea is DATA
 * CORRUPTION, a cause of its own).
 */
export type ExactCandidateResult =
  | { readonly ok: true; readonly candidate: ExactCandidate }
  | { readonly ok: false; readonly reason: string };

/** Decode a DB row into an exact-scan candidate (the reason when it fails). */
export function toExactCandidate(row: StoreRow): ExactCandidateResult {
  const raw = row.vector;
  const decoded = decodeFloat32Vector(raw as Uint8Array);
  if (!decoded) return { ok: false, reason: undecodableReason(raw) };
  return {
    ok: true,
    candidate: {
      entryId: Number(row.entry_id),
      values: decoded.values,
      model: row.model ?? null,
      dimensions: Number(row.dimensions ?? 0),
      source: row.source ?? null,
      type: row.type ?? '',
      summary: row.summary ?? '',
    },
  };
}

/** The reason a stored bytea could not be decoded (TDD §6.2 — data corruption). */
function undecodableReason(raw: unknown): string {
  if (!(raw instanceof Uint8Array)) return 'not_a_buffer';
  if (raw.byteLength !== EMBEDDING_DIMENSIONS * 4) return 'unexpected_byte_length';
  return 'non_finite_component';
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
): AnnSearchHit {
  const distance = row.distance === null || row.distance === undefined ? 0 : Number(row.distance);
  return {
    entryId: Number(row.entry_id),
    score: 1 - distance,
    source: row.source ?? null,
    type: row.type ?? '',
    summary: row.summary ?? '',
    retrievalMode: mode,
    model: row.model ?? null,
    dimensions: Number(row.dimensions ?? 0),
  };
}
