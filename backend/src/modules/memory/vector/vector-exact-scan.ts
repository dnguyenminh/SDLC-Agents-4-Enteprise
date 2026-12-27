/**
 * The row handling of the KB vector read path — SA4E-467 (TDD §7.3 R-5, §9.2).
 *
 * The pure logic of the two strategies: the O(N) cosine scan of the exact-scan
 * fallback and the per-row validation of the ANN result set (defence in
 * depth). The dimension / model validation happens HERE (not in SQL) so a
 * mismatch is SKIPPED and COUNTED (AC-A.7) instead of being silently filtered
 * away.
 */

import type { Logger } from 'pino';
import { cosineSimilarity, EMBEDDING_DIMENSIONS } from './bytea-to-vector.js';
import type { AnnSearchHit, ExactCandidate } from './vector-store-mapper.js';
import type { VectorSearchHit } from './models.js';
import type { VectorRuntimeMetrics } from './ann-circuit-breaker.js';

/** The skip counters of one query. */
export interface SkipCounters {
  dimension: number;
  model: number;
}

/** The reason vocabulary of the per-row validation (TDD §6.2). */
export type RowSkipReason = 'dimension_mismatch' | 'model_mismatch';

/** A row that failed the per-row validation (the reason is logged). */
export interface RowSkip {
  readonly entryId: number;
  readonly reason: RowSkipReason;
  readonly expected: string | number;
  readonly actual: string | number | null;
}

/** The outcome of the per-row validation of the ANN result set. */
export interface AnnValidation {
  readonly hits: VectorSearchHit[];
  readonly skips: RowSkip[];
}

/**
 * Validate EVERY row the ANN query returned (defence in depth — TDD §7.3 R-5).
 *
 * The SQL filter already enforces `dimensions = 384 AND model = ?`; the
 * application re-checks both fields on EVERY returned row, so a row that
 * slipped through the filter is skipped and counted, never scored. The
 * precedence is the one of the exact scan: the model mismatch wins.
 */
export function validateAnnRows(
  rows: readonly AnnSearchHit[],
  model: string,
  skipped: SkipCounters,
): AnnValidation {
  const hits: VectorSearchHit[] = [];
  const skips: RowSkip[] = [];
  for (const row of rows) {
    const skip = rowSkip(row, model);
    if (!skip) { hits.push(row); continue; }
    if (skip.reason === 'model_mismatch') skipped.model += 1;
    else skipped.dimension += 1;
    skips.push(skip);
  }
  return { hits, skips };
}
/** Why a returned row must be skipped (the model mismatch wins), or null when it is valid. */
function rowSkip(row: AnnSearchHit, model: string): RowSkip | null {
  if (row.model !== model) {
    return { entryId: row.entryId, reason: 'model_mismatch', expected: model, actual: row.model };
  }
  if (row.dimensions !== EMBEDDING_DIMENSIONS) {
    return {
      entryId: row.entryId, reason: 'dimension_mismatch',
      expected: EMBEDDING_DIMENSIONS, actual: row.dimensions,
    };
  }
  return null;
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

/**
 * Log + count every row the per-row validation skipped (never silent).
 *
 * The reason and the `entry_id` of the row are part of the log line — an
 * operator must be able to find the offending row (TDD §6.2).
 */
export function logRowSkips(
  logger: Logger,
  metrics: VectorRuntimeMetrics,
  skips: readonly RowSkip[],
): void {
  for (const skip of skips) {
    metrics.recordSkipped(skip.reason);
    logger.warn(
      {
        entry_id: skip.entryId, reason: skip.reason, expected: skip.expected,
        actual: skip.actual, component: 'KbVectorSearch',
      },
      'An ANN row failed the per-row validation — the row is skipped',
    );
  }
}
