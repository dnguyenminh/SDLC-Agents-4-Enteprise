/**
 * SA4E-445 — divide-and-conquer delegation rounds (public facade).
 *
 * UAT lesson (export 212139): a small-tier coordinator that spawns ONE round of
 * 2 workers and then stops produces a shallow report — workers fail (timeout /
 * circuit-breaker) and their scope is silently dropped. Small models cannot
 * compensate by doing the work themselves (their own 16K context fills up and
 * the report degrades into invented content).
 *
 * Correct strategy = CHIA ĐỂ TRỊ: multiple rounds of many sub-agents.
 *   Round 1        — N workers review their scope.
 *   Round 2        — a VERIFIER for every reviewer that produced findings, and
 *                    a RECREATE for every agent that died (once).
 *   Round 3 (cap)  — one last pass for what is still open.
 *
 * SA4E-445 fix #7: a STILL-RUNNING worker is NEVER re-spawned — the scope has
 * at most ONE live owner. The implementation is split across three modules:
 *   - delegation-types.ts       — the shared types;
 *   - delegation-specs.ts       — the worker briefs;
 *   - delegation-round-policy.ts — the round policy (running/dead/fulfilled).
 *
 * This module keeps the ORIGINAL public API (every existing caller and test
 * imports from here) and the pure text helpers.
 */
import { MAX_DELEGATION_ROUNDS } from './constants.js';

export { MAX_DELEGATION_ROUNDS };

/**
 * The findings signal lives in worker-findings-signal.ts (SA4E-445 fix #6).
 * Re-exported so the public API of this module is unchanged for every caller.
 */
export { hasRealFindings } from './worker-findings-signal.js';

export { buildInitialSpecs, buildRetrySpec, buildVerifierSpec } from './delegation-specs.js';
export type { RetryContext } from './delegation-types.js';
export { classifyWorkerResult, gapRound, nextRoundSpecs } from './delegation-round-policy.js';
export type { DelegationRound, RoundContext, WorkerOutcome, WorkerSpec } from './delegation-types.js';

/** Max chars of a single worker's findings kept in the injected summary. */
export const PER_WORKER_OUTPUT_CAP = 1200;

/** Extract the reply text from a `wrapPeerReply` envelope (best-effort). */
export function unwrapPeerReply(output: string): string {
  const begin = '--- begin peer content ---';
  const end = '--- end peer content ---';
  const start = output.indexOf(begin);
  const stop = output.indexOf(end);
  if (start !== -1 && stop !== -1 && stop > start) {
    return output.slice(start + begin.length, stop).trim();
  }
  return output.trim();
}

/** Truncate a worker's findings to a bounded, readable snippet. */
export function snippet(text: string, cap = PER_WORKER_OUTPUT_CAP): string {
  const clean = text.replace(/\s+\n/g, '\n').trim();
  if (clean.length <= cap) return clean;
  return `${clean.slice(0, cap).trimEnd()}…`;
}
