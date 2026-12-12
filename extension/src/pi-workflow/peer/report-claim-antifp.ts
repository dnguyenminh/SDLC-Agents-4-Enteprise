/**
 * SA4E-454 M2 (bits H3/H4) — the ANTI-FALSE-POSITIVE rules the two new
 * downgrade gates (Execution Proof, Line-Coverage) share.
 *
 * A gate must NEVER label:
 *   - a DENIAL (the honest "I could not run X" — the shared `DENIAL_RE`);
 *   - a PROPOSAL / future sentence ("nên chạy", "should run", "to verify",
 *     "cần chạy" — advice is not a success claim);
 *   - a line that ALREADY carries a system note (idempotency — ANY
 *     `[SYSTEM-CHECK` / `[UNVERIFIED` / `[CHECKER` marker, this pass's own
 *     included, or one an earlier pass appended to the working copy).
 */
import { DENIAL_RE } from './report-block-downgrade.js';

/**
 * A proposal / future / recommendation sentence — advice, never a claim.
 * (JS `\b` treats Vietnamese letters as NON-word chars ⇒ the Vietnamese
 * branches carry NO `\b` — their phrases are specific enough.)
 */
export const FUTURE_PROPOSAL_RE =
  /\b(?:to\s+verify|to\s+review|to\s+check|should\s+(?:run|be\s+run|verify|check)|must\s+(?:run|be\s+run)|(?:can|could|would|will)\s+(?:run|be\s+run)|let'?s\s+run|recommend(?:ed|ing)?\s+(?:running|to\s+run)|next\s+steps?)\b|(?:nên\s+(?:chạy|kiểm\s+tra|check|review|verify|run)|cần\s+(?:chạy|kiểm\s+tra|check|review|verify|run)|hãy\s+(?:chạy|kiểm\s+tra|check|run)|sẽ\s+(?:chạy|kiểm\s+tra|check|run)|hoặc\s+(?:chạy|kiểm\s+tra|run)|đề\s+nghị|bước\s+tiếp\s+theo)/i;

/** ANY system note of ANY pass (the idempotency guard of the append passes). */
export const ANY_SYSTEM_NOTE_RE = /\[SYSTEM-CHECK|\[UNVERIFIED|\[CHECKER|\[VERDICT\b/;

/** True when the line must be left untouched by the append-only gates. */
export function isSkippedByClaimGates(line: string, workingLine?: string): boolean {
  if (!line.trim()) return true;
  if (ANY_SYSTEM_NOTE_RE.test(line)) return true;
  if (workingLine !== undefined && ANY_SYSTEM_NOTE_RE.test(workingLine)) return true;
  return DENIAL_RE.test(line);
}
