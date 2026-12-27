/**
 * verify-v6prime-checklist.mjs — the `V-6-prime` row of the checklist.
 *
 * SA4E-467 TDD §4.8.3.1 (D33) — the row is the reader-facing summary of the
 * V-6′ verdict. It MUST carry the NEW criterion (the numbers `0,30`, `0,10`,
 * `0,90`, `0,95`, `0,20`, `1,96`) and it MUST NEVER name the withdrawn v3.1
 * absolute floor.
 *
 * F-9 — the row carries the SAME three states as the verdict (`true` /
 * `false` / `null` — "not measured" is never a silent pass).
 *
 * PURE — no I/O.
 */
import { checklistPassedState } from './verify-checks.mjs';

/** The criterion of the row — the same numbers as the published `criterion`. */
export const V6P_CHECKLIST_CRITERION = 'p05 >= max(0,30 ; p05_pop - 0,10) AND p50 >= 0,90 AND p50_pop >= 0,90 AND inside the tolerance band';

/** The `V-6-prime` row of the verification checklist. */
export function buildV6PrimeCheck(v6prime) {
  return {
    id: 'V-6-prime',
    description: `V-6' drift-invariant re-embed check over ${v6prime.n} rows of the pinned population `
      + `(p05 >= max(0,30 ; p05_pop - 0,10) AND p50 >= 0,90 AND p50_pop >= 0,90 `
      + `AND |r_s - r_pop| <= 0,20 + 1,96*sqrt(r_pop*(1-r_pop)/n) `
      + `where r_s = the share of cosine < 0,95; ${v6prime.nonComparable} non-comparable)`,
    expected: V6P_CHECKLIST_CRITERION,
    actual: v6prime.passed === null ? `not measured (${v6prime.reason})` : v6prime.passed,
    passed: checklistPassedState(v6prime.passed),
  };
}
