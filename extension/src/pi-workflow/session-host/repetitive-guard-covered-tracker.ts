/**
 * SA4E-445 Vòng 6 (Trụ cột 2) — the TRACKER of the COVERED (subset) re-reads.
 *
 * WHY THE COUNTER MUST LIVE WITH THE SESSION (and not with the turn):
 * the guard is re-created for EVERY TURN (`createRepetitiveToolCallGuard` →
 * `createGuardState` — "the circuit breaker of one turn"), so a counter kept
 * in the guard state forgets the reads of the PREVIOUS turns. A worker that
 * re-reads the lines it already holds ONCE PER TURN would then never be
 * caught — the guard silently became a pass-through (the live workers died at
 * Turn 2 because the FIRST covered read aborted the whole session).
 *
 * The counter is therefore kept per (sessionId, filePath) in RAM — the same
 * pattern as `evicted-reads-tracker.ts` — and it is cleared when the session
 * is purged (`session-evidence-purge.ts`).
 *
 * THE COUNT IS PER FILE (not per range): the loop spans many different ranges
 * (1-88, then 88-88, then 50-60 …) but they all point at lines the worker
 * ALREADY holds, so the identical-range counter (`readCounts`) cannot see it.
 */
import { pathKey } from '../peer/worker-path-key.js';

/** The covered (subset) re-read counts per session (RAM only). */
const coveredReads = new Map<string, Map<string, number>>();

/** The cap of the tracked files per session (the RAM stays bounded). */
const MAX_TRACKED_FILES = 200;

/** The counter map of one session (created on demand). */
function countsOf(sessionId: string): Map<string, number> {
  const current = coveredReads.get(sessionId) ?? new Map<string, number>();
  coveredReads.set(sessionId, current);
  return current;
}

/** Drop the oldest file when the session map grows past the cap. */
function trimCounts(counts: Map<string, number>): void {
  if (counts.size <= MAX_TRACKED_FILES) return;
  const oldest = counts.keys().next();
  if (!oldest.done) counts.delete(oldest.value);
}

/**
 * Count ONE covered (subset) re-read of a file.
 *
 * @param sessionId - the session (the counter is per session + per file).
 * @param filePath - the file (normalized with `pathKey`).
 * @returns the new count of that file in that session (0 without a session).
 */
export function markCoveredRead(sessionId: string | undefined, filePath: string): number {
  if (!sessionId) return 0;
  const counts = countsOf(sessionId);
  const key = pathKey(filePath);
  const seen = (counts.get(key) ?? 0) + 1;
  counts.set(key, seen);
  trimCounts(counts);
  return seen;
}

/**
 * How often the file was re-read with a covered range (0 when never).
 *
 * @param sessionId - the session of the counter.
 * @param filePath - the file (normalized with `pathKey`).
 */
export function coveredReadCount(sessionId: string | undefined, filePath: string): number {
  if (!sessionId) return 0;
  return coveredReads.get(sessionId)?.get(pathKey(filePath)) ?? 0;
}

/** Forget the covered re-reads of a session (the session was purged). */
export function clearCoveredReads(sessionId: string): void {
  coveredReads.delete(sessionId);
}
