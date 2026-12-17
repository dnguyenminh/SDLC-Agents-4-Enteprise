/**
 * The exact-scan candidate collection — SA4E-467 (TDD §4.9 Q-2).
 *
 * The dimension / model validation happens in the APPLICATION so a mismatch
 * is SKIPPED and COUNTED (AC-A.7), not silently filtered away by SQL. The
 * collection lives in its own module so the store keeps ONE responsibility
 * (the persistence) and the scan keeps ONE (the validation).
 */
import type { Logger } from 'pino';
import type { VectorRuntimeMetrics } from './ann-circuit-breaker.js';
import { toExactCandidate, type ExactCandidate, type StoreRow } from './vector-store-mapper.js';

/**
 * The exact-scan candidates of the given rows — O(N) in RAM.
 *
 * An undecodable `bytea` is SKIPPED (the counter + the WARN make it visible)
 * — it never reaches the caller as a "candidate".
 */
export function collectExactCandidates(
  rows: readonly StoreRow[],
  metrics: VectorRuntimeMetrics,
  logger: Logger,
): ExactCandidate[] {
  const candidates: ExactCandidate[] = [];
  for (const row of rows) {
    const result = toExactCandidate(row);
    if (!result.ok) {
      metrics.recordSkipped('undecodable');
      logger.warn(
        { entry_id: Number(row.entry_id), reason: result.reason, component: 'KbVectorStore' },
        'The stored bytea could not be decoded — the row is skipped',
      );
      continue;
    }
    candidates.push(result.candidate);
  }
  return candidates;
}
