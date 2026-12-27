/**
 * SA4E-445 Bug #3: safe failure categories for cross-tab error reporting.
 *
 * Problem: `curateReason()` collapsed every internal error into the generic
 * CURATED_FALLBACK_REASON ("session turn failed"), so the coordinator could
 * not distinguish a circuit-breaker doom-loop from a context overflow from
 * an unknown crash — and retried blindly, then gave up based on a wrong
 * inference.
 *
 * Fix: a fixed-vocabulary enum of categories that are SAFE to expose (no
 * paths, no credentials, no raw messages). `classifyFailure()` maps raw
 * error text to a category BEFORE curating; the category travels both in
 * the curated message and in `PeerError.details`.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `failure-category.js`.
 *
 * - failure-category-types.ts   — the safe category union
 * - failure-category-summary.ts — the safe summary line of a category
 * - failure-category-retry.ts   — the retry decision of a category
 */
import type { WorkerFailureCategory } from './failure-category-types.js';
import { categorySummary } from './failure-category-summary.js';
import { retryGuidance } from './failure-category-retry.js';

/** Every safe category as it appears in a curated message (UNKNOWN excluded). */
const ALL_CATEGORIES: readonly WorkerFailureCategory[] = [
  'CIRCUIT_BREAKER_REPETITIVE_LOOP',
  'CIRCUIT_BREAKER_EMPTY_SEARCH',
  'CIRCUIT_BREAKER_TOOL_FAILURE',
  'CIRCUIT_BREAKER_TRUNCATION',
  'CONTEXT_OVERFLOW',
  'GOVERNANCE_BUDGET',
  'WORKER_TIMEOUT',
  'CANCELLED',
  // SA4E-454 dot 8.7.7: a worker that exhausted its 429 retries is tagged
  // RATE_LIMITED (peer-429-retry.ts) so the coordinator sees the real cause.
  'RATE_LIMITED',
  // SA4E-454 dot 8.7.10: exhausted retries of the OTHER transient errors
  // (timeout / network / 5xx) are tagged TRANSIENT_ERROR the same way.
  'TRANSIENT_ERROR',
];

/** Marker → category map. Extend here when new guards add messages. */
const CATEGORY_MARKERS: ReadonlyArray<{ marker: string; category: WorkerFailureCategory }> = [
  { marker: 'REPETITIVE_TOOL_LOOP', category: 'CIRCUIT_BREAKER_REPETITIVE_LOOP' },
  { marker: 'REPETITIVE_EMPTY_SEARCH', category: 'CIRCUIT_BREAKER_EMPTY_SEARCH' },
  { marker: 'REPETITIVE_TOOL_FAILURE', category: 'CIRCUIT_BREAKER_TOOL_FAILURE' },
  { marker: 'Turn aborted: ', category: 'CIRCUIT_BREAKER_TRUNCATION' },
  { marker: 'exceed_context_size_error', category: 'CONTEXT_OVERFLOW' },
  { marker: 'PI_', category: 'GOVERNANCE_BUDGET' },
  { marker: 'governance', category: 'GOVERNANCE_BUDGET' },
  { marker: 'budget', category: 'GOVERNANCE_BUDGET' },
  { marker: 'WORKER_TIMEOUT', category: 'WORKER_TIMEOUT' },
  { marker: 'WORKER_CANCELLED', category: 'CANCELLED' },
];

/**
 * SA4E-445 PHẦN 18 (`Q1`) — the canonical TRIP MARKERS of the guards.
 *
 * ONE registry: every guard banner carries one of these tokens. The verifier
 * (`finding-verify-run.ts`) MUST use THIS list — its hard-coded subset knew
 * only 3 of the 7 trip reasons, so the banner of a DEAD worker
 * (`REPETITIVE_TOOL_FAILURE`) passed the citation check and was published as
 * `[SYSTEM-CHECK VERIFIED]`.
 */
export const TRIP_MARKERS: readonly string[] = [
  'REPETITIVE_TOOL_FAILURE_CLASS',
  'REPETITIVE_TOOL_FAILURE',
  'REPETITIVE_TOOL_LOOP',
  'REPETITIVE_EMPTY_SEARCH',
  'CIRCUIT_BREAKER',
  'TOKEN_HEADROOM_REACHED',
  'TOOL_BUDGET_REACHED',
];

/**
 * Classify a raw error message into a safe category.
 * Order matters: a category TOKEN already present in a curated message is
 * matched first (classification must be idempotent — the summary lines and
 * retry task re-classify the curated PEER_007 text, whose generic
 * "…rejected by context governance…" prefix would otherwise win), then the
 * raw guard markers.
 * @param raw - Raw error message (may contain paths/credentials)
 * @returns The safe category; UNKNOWN when no marker matches
 */
export function classifyFailure(raw: string): WorkerFailureCategory {
  for (const category of ALL_CATEGORIES) {
    if (raw.includes(category)) return category;
  }
  for (const { marker, category } of CATEGORY_MARKERS) {
    if (raw.includes(marker)) return category;
  }
  return 'UNKNOWN';
}

/** True when the category is a circuit-breaker trip (retry needs a changed strategy). */
export function isCircuitBreaker(category: WorkerFailureCategory): boolean {
  return category.startsWith('CIRCUIT_BREAKER_');
}

/**
 * Guidance for a RAW failure message — '' when the category is unknown, so a
 * generic failure is never dressed up with advice that does not apply to it.
 * @param raw - Curated or raw error text (classified, never copied)
 */
export function guidanceForFailure(raw: string): string {
  const category = classifyFailure(raw);
  return category === 'UNKNOWN' ? '' : retryGuidance(category);
}

/** Re-export the guard message constants so dispatch.ts has a single import. */
export { REPETITIVE_TOOL_LOOP_MESSAGE, REPETITIVE_EMPTY_SEARCH_MESSAGE, REPETITIVE_TOOL_FAILURE_MESSAGE } from '../session-host/repetitive-tool-call-guard.js';

export type { WorkerFailureCategory } from './failure-category-types.js';
export { categorySummary, retryGuidance };
