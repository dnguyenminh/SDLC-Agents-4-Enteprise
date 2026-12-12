/**
 * SA4E-445 — the WORKER FINDINGS SIGNAL.
 *
 * "Did this worker actually find something?" is the question that decides
 * whether a delegation scope is COVERED or a GAP. Getting it wrong is how a
 * failed worker silently disappears from the final report.
 *
 * The signal is resolved in this order:
 *   1. the REPORT PROTOCOL sentinel (`FINDINGS: <n>`) — authoritative and
 *      language-independent by construction (fix #6);
 *   2. the structural heuristics (a citation / a heading / a verdict, and the
 *      language-bound "nothing found" phrases) — the fallback for a worker
 *      that did not emit the sentinel.
 *
 * Extracted from delegation-rounds.ts so that file stays inside the
 * 200-line budget; the public API is unchanged (`delegation-rounds.ts`
 * re-exports `hasRealFindings`).
 */
import { isIntentOnly, stripLeadingIntentChatter } from './worker-intent-filter.js';
import {
  hasNegativeConclusion,
  hasStructuredFinding,
  stripCrossValidationBlock,
} from './worker-report-shape.js';
import { findingsSignal } from './worker-report-protocol.js';

/** Markers that mean the worker did NOT produce real findings (trip / no-op). */
const NON_FINDINGS_MARKERS = [
  'TOKEN_HEADROOM_REACHED',
  'TOOL_BUDGET_REACHED',
  'CIRCUIT_BREAKER',
  'REPETITIVE_TOOL',
  'REPETITIVE_EMPTY_SEARCH',
  'Turn aborted by Circuit Breaker',
  'no findings returned',
];

/**
 * True when a worker reply contains something worth verifying.
 *
 * @param text - The raw worker reply (envelope or plain text)
 */
export function hasRealFindings(text: string): boolean {
  const t = stripLeadingIntentChatter(stripCrossValidationBlock(text ?? ''));
  if (t.length === 0 || isIntentOnly(t)) return false;
  if (NON_FINDINGS_MARKERS.some((m) => t.includes(m))) return false;
  // SA4E-445 fix #6: the REPORT PROTOCOL is authoritative and language-
  // independent — "FINDINGS: 0" means the scope is uncovered (retry), "FINDINGS: n"
  // means there is something to verify. The prose regex below is only the
  // fallback for a worker that did not emit the sentinel.
  const signal = findingsSignal(t);
  if (signal === 'zero') return false;
  if (signal === 'some') return true;
  // SA4E-445 fix #1: "nothing found" (in ANY language — "no findings",
  // "không phát hiện lỗ hổng") is NOT a finding — the scope stays uncovered
  // and must be retried with a narrower scope instead of being reported as
  // a successful review.
  if (hasNegativeConclusion(t) && !hasStructuredFinding(t)) return false;
  return true;
}
