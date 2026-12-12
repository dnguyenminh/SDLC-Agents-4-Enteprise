/**
 * SA4E-445 fix #5 — LINE verification for worker findings.
 *
 * Two line-level questions the file-level check could not answer:
 *
 *  A. BOUNDS — a cited `file:12-20` is only real when the file has at least
 *     20 lines. (Catches "line 200-265 of a 36-line file".)
 *
 *  B. CONTENT — the cited line range must contain the evidence the finding
 *     quotes. (The live UAT of 2026-11-26: every report that cited lines was
 *     WRONG — the code had moved, the file-level check still passed it.)
 *
 * SA4E-450 (the live r15 report — 4 fabricated coordinator findings):
 *   - S1 — the FENCED code is the evidence ⇒ it is judged on its OWN;
 *   - S2 — an ABSENCE claim is skipped ONLY when the block quotes NO fenced code;
 *   - S3 — every block of a verdict scope is verified;
 *   - S4 — the shared `[CONFIRMED]` heading is downgraded;
 *   - S5 — the ESCAPE is closed: a CLAIM that owns NO anchor is never skipped
 *     in silence (finding-claim-ownership.ts);
 *   - S6 — the ESCAPE is closed in its other variant: a block that quotes code
 *     but has NO claim at all ⇒ EVERY citation becomes a claim
 *     (finding-claim-fallback.ts).
 *
 * Fail-safe rules (a legitimate finding is NEVER downgraded):
 *   - a span that is nowhere in the file is INCONCLUSIVE (never a verdict);
 *   - an ABSENCE claim without fenced code is SKIPPED;
 *   - a REFERENCE citation (a `Ghi chú:` note) is NEVER blamed — a block that
 *     HAS a claim keeps the reference out of the ownership;
 *   - one correctly anchored span keeps the citation supported.
 */
import { citesOf, type Cite } from './finding-citations.js';
import { citeMarksOf, type CiteMark } from './finding-cite-marks.js';
import { resolveCiteAbs } from './finding-cite-path.js';
import { fileLines, matchLines, readSource } from './source-matcher.js';
import { fencedAnchorsAt, inlineAnchorsAt, type AnchorAt } from './source-matcher-anchors.js';
import { findDrift } from './finding-line-drift.js';
import { stripCrossValidationBlock } from './worker-report-shape.js';
import { citedLines, label } from './finding-line-range.js';
import { effectiveClaimMarks } from './finding-claim-fallback.js';
import { splitBlocks } from './finding-block-split.js';
import { unbacked } from './finding-claim-unbacked.js';
import type { LineContentCheck } from './finding-line-content-types.js';

/**
 * Absence claims — the cited line is EXPECTED to lack the claimed symbol.
 * Only used to SUPPRESS a check, never to trigger one.
 */
const ABSENCE_RE = new RegExp([
  '\\b(?:missing|lacks?|lacking|absent|untested|not tested|not covered|gap)\\b',
  '\\bno\\s+(?:test|tests|coverage|test\\s+case|test\\s+cases|assertion|assertions|check|checks|validation|error handling|guard)\\b',
  '\\b(?:thiếu|chưa\\s+(?:có|kiểm\\s+thử|được\\s+kiểm\\s+thử))\\b',
  '\\bkhông\\s+có\\s+(?:test|kiểm\\s+thử|coverage|phủ|assertion|check|validation)\\b',
].join('|'), 'i');

/** The drift verdict of one cited file. */
export type { LineContentCheck } from './finding-line-content-types.js';

/** The raw lines of a file (empty when unreadable). */
export { fileLines } from './source-matcher.js';

/**
 * The claim whose file HOLDS the anchor (the evidence semantics).
 *
 * SA4E-450 (TA F3) — the EVIDENCE belongs to the file that really contains
 * it. The proximity alone let an INCIDENTAL mention (a second real file named
 * in the prose or in a `**Source:**` line) steal the quote of the claim it
 * follows ⇒ the quote was checked against the wrong file ⇒ a REAL finding was
 * downgraded. The proximity stays the FALLBACK (the quote is nowhere ⇒ the
 * fabrication is blamed on the nearest claim).
 */
function holderOf(
  anchor: AnchorAt, marks: readonly CiteMark[], root: string, siblings: readonly string[],
): string | undefined {
  for (const mark of marks) {
    if (mark.kind !== 'claim') continue;
    const abs = resolveCiteAbs(root, mark.rel, siblings);
    if (!abs) continue;
    const src = readSource(abs);
    if (!src) continue;
    if (matchLines(src, anchor.anchor).length > 0) return mark.rel;
  }
  return undefined;
}

/**
 * The cited file that owns an anchor (the NEAREST CLAIM citation owns it).
 *
 * SA4E-450 — a REFERENCE (a `Ghi chú:` note) never owns an anchor and never
 * takes part in the proximity: a note must not steal the evidence of the
 * claim it follows (AC-450-7d).
 *
 * SA4E-450 (TA F3) — the claim whose file HOLDS the anchor owns it; the
 * proximity is the fallback for a quote that exists NOWHERE.
 */
function ownerOf(
  anchor: AnchorAt, marks: readonly CiteMark[], root: string, siblings: readonly string[],
): string | undefined {
  const holder = holderOf(anchor, marks, root, siblings);
  if (holder) return holder;
  let best: CiteMark | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const mark of marks) {
    if (mark.kind !== 'claim') continue;
    const distance = Math.abs(mark.line - anchor.line);
    if (distance < bestDistance) { best = mark; bestDistance = distance; }
  }
  return best?.rel;
}

/** The anchors that belong to ONE cited file (the code nearest to it). */
function ownedAnchors(
  anchors: readonly AnchorAt[], marks: readonly CiteMark[], rel: string,
  root: string, siblings: readonly string[],
): string[] {
  return anchors.filter((a) => ownerOf(a, marks, root, siblings) === rel).map((a) => a.anchor);
}

/** The drift verdict of ONE cited file of a block. */
function checkCite(
  cite: Cite, anchors: readonly AnchorAt[], marks: readonly CiteMark[],
  root: string, siblings: readonly string[], block: string,
): LineContentCheck | undefined {
  const owned = ownedAnchors(anchors, marks, cite.rel, root, siblings);
  if (owned.length === 0) return unbacked(cite, anchors, marks, root, siblings, block);
  const abs = resolveCiteAbs(root, cite.rel, siblings);
  if (!abs) return undefined;
  const src = readSource(abs);
  if (!src) return undefined;
  const reason = findDrift(src, owned, citedLines(cite.ranges), fileLines(abs));
  return reason ? { ref: `${cite.rel}:${label(cite.ranges)}`, found: false, reason } : undefined;
}

/** The drift checks of ONE block (one finding). */
function checkBlock(block: string, root: string, siblings: readonly string[]): LineContentCheck[] {
  const fenced = fencedAnchorsAt(block);
  // SA4E-450 S2: the absence wording suppresses the check ONLY when the block
  // quotes NO fenced code — a fenced snippet is real evidence.
  if (fenced.length === 0 && ABSENCE_RE.test(block)) return [];
  // SA4E-445 W3: a REFUTED block is a verifier rejecting a finding — the
  // cited lines from Round 1 legitimately don't contain the claimed evidence.
  if (/\bREFUTED\b/i.test(block)) return [];
  // SA4E-450 S1: the fenced code is the evidence ⇒ it is judged on its own.
  const anchors = fenced.length > 0 ? fenced : inlineAnchorsAt(block);
  if (anchors.length === 0) return [];
  // SA4E-450 S6: a block that quotes code but has NO claim ⇒ EVERY citation
  // becomes a claim (fail-closed) ⇒ nobody owns the anchor in silence.
  const marks = effectiveClaimMarks(citeMarksOf(block));
  const out: LineContentCheck[] = [];
  for (const cite of citesOf(block)) {
    const check = checkCite(cite, anchors, marks, root, siblings, block);
    if (check) out.push(check);
  }
  return out;
}

/**
 * Check every cited line range against the evidence the finding quotes.
 *
 * The text is split into blocks (one finding per block) so a claim about a
 * missing test never suppresses — or is suppressed by — another finding.
 *
 * SA4E-450 (TA F2) — the split is FENCE-AWARE: a blank line INSIDE a fenced
 * code block never cuts the evidence in two (the old split broke the fence and
 * the fabricated code escaped the check).
 *
 * @param text - The finding text (a single finding or a whole worker report)
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve (a bare name is disambiguated
 *   by their folder — SA4E-445 vá 4 (P2))
 */
export function checkLineContent(
  text: string, root: string, siblings: readonly string[] = [],
): LineContentCheck[] {
  const body = stripCrossValidationBlock(text ?? '');
  if (!body.trim()) return [];
  const blocks = splitBlocks(body);
  return blocks.flatMap((b) => checkBlock(b, root, siblings));
}

// The BOUNDS check moved to its own module (one concern per file) — the public
// API of this module stays unchanged for every existing caller.
export { checkLineBounds } from './finding-line-bounds.js';
export type { BoundCheck } from './finding-line-bounds.js';
