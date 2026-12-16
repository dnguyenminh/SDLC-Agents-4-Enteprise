/**
 * The exact-scan strategy of the KB vector read path — SA4E-467 (TDD §9.2).
 *
 * The O(N) cosine scan in RAM. The dimension / model validation happens HERE
 * (not in SQL) so a mismatch is SKIPPED and COUNTED (AC-A.7) instead of
 * being silently filtered away.
 */

import type { Logger } from 'pino';
import { cosineSimilarity, EMBEDDING_DIMENSIONS } from './bytea-to-vector.js';
import type { ExactCandidate } from './vector-store.js';
import type { VectorSearchHit } from './models.js';

/** The skip counters of one query. */
export interface SkipCounters {
  dimension: number;
  model: number;
}

/**
 * Score the candidates against the query vector.
 *
 * The rows whose model or dimensions do not match the query space are
 * skipped and counted — they are never scored.
 */
export function exactScan(
  candidates: readonly ExactCandidate[],
  queryVector: Float32Array,
  model: string,
  limit: number,
  skipped: SkipCounters,
): VectorSearchHit[] {
  const scored: VectorSearchHit[] = [];
  for (const candidate of candidates) {
    if (candidate.model !== model) { skipped.model += 1; continue; }
    if (candidate.dimensions !== EMBEDDING_DIMENSIONS) { skipped.dimension += 1; continue; }
    scored.push({
      entryId: candidate.entryId,
      score: cosineSimilarity(candidate.values, queryVector),
      source: candidate.source,
      type: candidate.type,
      summary: candidate.summary,
      retrievalMode: 'exact_scan_fallback',
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/** Log the skipped rows (the degradation must never be silent). */
export function logSkipped(logger: Logger, skipped: SkipCounters): void {
  if (skipped.dimension > 0 || skipped.model > 0) {
    logger.warn(
      { skipped, component: 'KbVectorSearch' },
      'Some vector rows were skipped (dimension / model mismatch)',
    );
  }
}
