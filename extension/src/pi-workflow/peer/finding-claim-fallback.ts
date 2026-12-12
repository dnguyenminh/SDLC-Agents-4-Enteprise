/**
 * SA4E-450 — the FAIL-CLOSED FALLBACK of the CLAIM / REFERENCE model.
 *
 * THE VARIANT (measured by the SM on the live tree): a block that QUOTES code
 * but whose EVERY citation is a REFERENCE (`Ghi chú:`) had NO owner for the
 * anchor ⇒ the check was skipped in silence ⇒ a fabricated quote shipped as
 * `[CONFIRMED]`. It is the SAME escape class as the "claim that owns no anchor"
 * hole — a different trigger (the block has no subject at all).
 *
 * THE RULE: a block that quotes code MUST have a subject. When it has no
 * CLAIM at all, EVERY citation of the block is treated as a CLAIM
 * (fail-closed) ⇒ the evidence is checked against the files the block cites.
 *
 * THE FAIL-SAFE (a legitimate block is NEVER failed): a block that HAS a claim
 * keeps the current behaviour — a REFERENCE owns no anchor and is never blamed
 * (the AC-450-6 replay, AC-450-7b and AC-450-7d stay green).
 */
import type { CiteMark } from './finding-cite-marks.js';

/**
 * The EFFECTIVE marks of a block (the marks the checks run on).
 *
 * @param marks - Every citation of the block, with its kind
 * @returns The marks unchanged when the block HAS a claim; every mark as a
 *   claim when the block has NONE (the fail-closed fallback).
 */
export function effectiveClaimMarks(marks: readonly CiteMark[]): CiteMark[] {
  const claims = marks.filter((m) => m.kind === 'claim');
  if (claims.length > 0) return [...marks];
  return marks.map((m) => ({ ...m, kind: 'claim' as const }));
}
