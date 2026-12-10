/**
 * SA4E-450 — the UNBACKED CLAIM rule (the escape that must be closed).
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
 * THE FAIL-SAFE (a legitimate finding is NEVER downgraded):
 *   - a REFERENCE citation is never blamed (it owns no anchor by design);
 *   - a block WITHOUT anchors is inconclusive (never a verdict);
 *   - a file that cannot be resolved or read is never blamed (the missing-file
 *     pass owns that verdict).
 */
import { resolveCiteAbs } from './finding-cite-path.js';
import { matchLines, readSource } from './source-matcher.js';
import type { AnchorAt } from './source-matcher-anchors.js';

/** The reason of an unbacked claim (the in-band label reads it verbatim). */
const UNBACKED_REASON = 'the quoted evidence is not in this file';

/**
 * The reason of an UNBACKED claim (undefined = the claim is backed).
 *
 * @param rel - The cited file (workspace-relative)
 * @param anchors - Every evidence anchor of the block
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve (a bare name is disambiguated)
 */
export function unbackedClaimReason(
  rel: string, anchors: readonly AnchorAt[], root: string, siblings: readonly string[],
): string | undefined {
  if (anchors.length === 0) return undefined;
  const abs = resolveCiteAbs(root, rel, siblings);
  if (!abs) return undefined;
  const src = readSource(abs);
  if (!src) return undefined;
  if (anchors.some((a) => matchLines(src, a.anchor).length > 0)) return undefined;
  return UNBACKED_REASON;
}
