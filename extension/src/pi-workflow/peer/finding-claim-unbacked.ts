/**
 * SA4E-450 — the UNBACKED-CLAIM verdict (the escape that must stay closed).
 *
 * THE ESCAPE (measured on the live tree): ONE block carried TWO claims — the
 * quote belonged to CLAIM A, CLAIM B pointed at a file that does NOT hold the
 * quote. The anchor ownership gave the anchor to A ⇒ B was never checked ⇒
 * the fabricated finding shipped as CONFIRMED (the I2 escape).
 *
 * THE RULE: a CLAIM that owns NO anchor, in a block that HAS anchors, and
 * whose file holds NONE of the block's anchors ⇒ UNBACKED ⇒ the block fails
 * ("the quoted evidence is not in this file") ⇒ the in-band label lands on
 * the citation line of that claim ⇒ the verdict heading is downgraded.
 *
 * SA4E-450 (TA F3) — the SUBJECT rule: an UNBACKED claim is blamed ONLY when
 * it is the SUBJECT of the block (the block's own text names its file outside
 * the citation) or when NO claim backs the evidence at its cited range (the
 * fail-closed branch). A REAL finding that merely MENTIONS a second real file
 * (in its prose or in a `**Source:**` line) is never blamed.
 *
 * THE FAIL-SAFE (a legitimate finding is NEVER downgraded):
 *   - a REFERENCE citation is never blamed (it owns no anchor by design);
 *   - a block WITHOUT anchors is inconclusive (never a verdict);
 *   - a file that cannot be resolved or read is never blamed (the missing-file
 *     pass owns that verdict).
 */
import type { Cite } from './finding-citations.js';
import type { CiteMark } from './finding-cite-marks.js';
import type { AnchorAt } from './source-matcher-anchors.js';
import type { LineContentCheck } from './finding-line-content-types.js';
import { label } from './finding-line-range.js';
import { unbackedClaimReason } from './finding-claim-ownership.js';
import { evidenceBacked, isSubjectClaim } from './finding-claim-subject.js';

/** True when the cited file is a CLAIM (a REFERENCE citation is never blamed). */
export function isClaim(rel: string, marks: readonly CiteMark[]): boolean {
  return marks.some((m) => m.rel === rel && m.kind === 'claim');
}

/**
 * SA4E-450 (TA F3) — must this UNBACKED claim be blamed?
 *
 * A claim that owns no anchor and whose file holds none of the evidence is
 * blamed ONLY when it is the SUBJECT of the block (the block's own text names
 * its file outside the citation) or when NO claim backs the evidence at its
 * cited range (the fail-closed branch).
 *
 * THE FAIL-SAFE (a legitimate finding is NEVER downgraded): a REAL finding
 * that merely MENTIONS a second real file (in its prose or in a `**Source:**`
 * line) is NOT the subject and its evidence IS backed ⇒ it is never blamed.
 */
function blamesUnbacked(
  block: string, cite: Cite, anchors: readonly AnchorAt[], marks: readonly CiteMark[],
  root: string, siblings: readonly string[],
): boolean {
  if (isSubjectClaim(block, cite.rel)) return true;
  return !evidenceBacked(anchors, marks, root, siblings);
}

/**
 * The verdict of an UNBACKED claim (undefined = the claim is backed).
 *
 * @param cite - The cited file of the claim
 * @param anchors - Every evidence anchor of the block
 * @param marks - The effective citation marks of the block
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve
 * @param block - The text of the block (the finding)
 */
export function unbacked(
  cite: Cite, anchors: readonly AnchorAt[], marks: readonly CiteMark[],
  root: string, siblings: readonly string[], block: string,
): LineContentCheck | undefined {
  if (anchors.length === 0) return undefined;
  if (!isClaim(cite.rel, marks)) return undefined;
  const reason = unbackedClaimReason(cite.rel, anchors, root, siblings);
  if (!reason) return undefined;
  if (!blamesUnbacked(block, cite, anchors, marks, root, siblings)) return undefined;
  return { ref: `${cite.rel}:${label(cite.ranges)}`, found: false, reason };
}
