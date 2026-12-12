/**
 * SA4E-451 — the CASES of the defect-denial heuristic (the flip table + the
 * closed vocabulary) and the body builders of the end-to-end measurement.
 *
 * WHY A HELPER: the test file must stay under the 200-line gate; the TABLES
 * are the measured contract (the flip table of the TA + the vocabulary whose
 * classification must NOT change), the test file holds the assertions.
 *
 * THE CONTRACT:
 *   - a CLAIM line (a MISSING MECHANISM, an affirmation of a real defect)
 *     SURVIVES ⇒ the finding stays mandatory (the scope stays VERIFIED);
 *   - a DENIAL line leaves NOTHING ⇒ the verifier confirmed nothing.
 */

/** The CLAIM lines of the flip table (they MUST survive). */
export const CLAIM_LINES = [
  'no error handling at line 42',
  'no error handling, so the defect is real.',
  'should handle null gracefully; today it does not, so the bug is real.',
  'NOT safely handled, so the defect stands.',
  'no bounds check, which is a real bug.',
  'no issue with the lock, but the real defect is the missing memory barrier.',
];

/** The DENIAL lines of the flip table (they MUST leave nothing). */
export const DENIAL_LINES = [
  'does not have a null-safety issue.',
  'the code is correct, the claim does not hold.',
  'behaves as intended.',
  'cannot throw for an empty list.',
  'không có lỗi',
  'không phải là lỗi',
  'đúng như thiết kế',
];

/** The VIETNAMESE denial lines (the bilingual half of the flip table). */
export const VI_DENIAL_LINES = [
  'không có lỗi',
  'không phải là lỗi',
  'đúng như thiết kế',
];

/** The CLOSED claims — the classification of these lines must NOT change. */
export const CLOSED_CLAIMS = [
  'no error handling',
  'no error path',
  'no issue surfaced',
  'no problem reported',
  'No validation of the payload means a malformed input crashes the parser',
  'this is not a bug',
  'no bounds check',
  'no longer crashes',
];

/** The CLOSED denials — the classification of these lines must NOT change. */
export const CLOSED_DENIALS = [
  'no error found',
  'no bug',
  'no defect found',
  'no crash',
  'no issue found',
  'reads cleanly',
  'never returns undefined',
];

/**
 * A verifier body: one REFUTED finding + ONE verdict line under test.
 *
 * The REFUTED line makes the scope semantics COMPLETE: a claim survives ⇒ the
 * scope stays VERIFIED, a denial leaves nothing ⇒ the scope is REFUTED.
 *
 * @param line - The verdict line under test
 */
export function bodyWith(line: string): string {
  return [
    '1. backend/src/modules/pega/expression/ExprOperators.ts:37 — REFUTED — the claim does not hold.',
    `2. backend/src/modules/pega/expression/ExprOperators.ts:43 — CORRECTED — ${line}`,
    '',
    'FINDINGS: 2',
  ].join('\n');
}

/**
 * A body that carries ONE verdict line (the byte-faithful r16 lines).
 *
 * @param line - The verdict line under test
 */
export function bodyOf(line: string): string {
  return [line, '', 'FINDINGS: 1'].join('\n');
}
