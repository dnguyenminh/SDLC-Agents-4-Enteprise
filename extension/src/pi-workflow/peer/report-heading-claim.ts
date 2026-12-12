/**
 * SA4E-450 (TA F1) — the CLAIM of a verdict-marker HEADING.
 *
 * THE MEASURED DEFECT: the CONFIRMED-SCOPE pass verified the blocks of a
 * verdict heading but DROPPED the heading line from the first block ⇒ the
 * citation a heading carries itself (`### ✅ [CONFIRMED] … PegaRuleSimulator.ts:84-999`)
 * was NEVER verified ⇒ the heading stayed CONFIRMED although its own claim
 * pointed at a line range that does not exist.
 *
 * THE RULE: a heading that carries its OWN citation states a claim of its own.
 * That claim must hold:
 *   - the cited file must exist (the MISSING-FILE pass owns that verdict — it
 *     labels the heading and removes the fabricated finding);
 *   - the cited line range must be INSIDE the file (a range beyond the last
 *     line is a wrong line — it can never hold evidence);
 *   - the evidence of the scope must be AT the cited range (the code the
 *     finding quotes lives elsewhere ⇒ the heading drifted).
 *
 * THE FAIL-SAFE (a legitimate finding is NEVER downgraded):
 *   - a heading WITHOUT a citation states no claim of its own (the claim is
 *     what the BODY states) ⇒ it is never failed;
 *   - a heading that names a file the scope does NOT quote is not about that
 *     file ⇒ it is never failed.
 */
import { citesOf } from './finding-citations.js';
import { resolveCiteAbs } from './finding-cite-path.js';
import { fileLines, matchLines, readSource } from './source-matcher.js';
import { findDrift } from './finding-line-drift.js';
import { citedLines, label } from './finding-line-range.js';
import { checkLineBounds } from './finding-line-bounds.js';
import type { AnchorAt } from './source-matcher-anchors.js';
import type { BlockFailure } from './report-block-verdict.js';

/** The bounds failure of the heading's citation (undefined = the range fits). */
function boundsFailure(heading: string, rel: string, root: string): string | undefined {
  const bad = checkLineBounds(heading, root).find((b) => b.ref.startsWith(`${rel}:`) && !b.found);
  return bad ? `the cited line(s) are outside the file (${bad.ref})` : undefined;
}

/**
 * The failure of the heading's OWN claim (undefined = the heading survives).
 *
 * @param heading - The heading line
 * @param anchors - The evidence anchors of the scope (the fenced code)
 * @param root - Workspace root (repo root)
 */
export function headingClaimFailure(
  heading: string, anchors: readonly AnchorAt[], root: string,
): BlockFailure | undefined {
  const cites = citesOf(heading);
  if (cites.length === 0) return undefined; // the heading states no claim of its own
  for (const cite of cites) {
    const abs = resolveCiteAbs(root, cite.rel, []);
    if (!abs) continue; // the missing-file pass owns that verdict
    const src = readSource(abs);
    if (!src) continue;
    const bounds = boundsFailure(heading, cite.rel, root);
    if (bounds) return { reason: bounds, ref: `${cite.rel}:${label(cite.ranges)}` };
    const held = anchors.filter((a) => matchLines(src, a.anchor).length > 0).map((a) => a.anchor);
    if (held.length === 0) continue; // the heading names another file ⇒ not its claim
    const reason = findDrift(src, held, citedLines(cite.ranges), fileLines(abs));
    if (reason) return { reason, ref: `${cite.rel}:${label(cite.ranges)}` };
  }
  return undefined;
}
