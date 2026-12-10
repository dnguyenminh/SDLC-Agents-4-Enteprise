/**
 * SA4E-450 (TA F3) — the SUBJECT of a claim (the file the finding is ABOUT).
 *
 * THE MEASURED FALSE POSITIVE: the unbacked-claim rule blamed EVERY claim
 * whose file holds none of the quoted code. A REAL finding that merely MENTIONS
 * a second real file (in its prose or in a `**Source:**` line) was therefore
 * downgraded — a legitimate finding was labelled as fabricated.
 *
 * THE RULE (ownership / proximity / evidence — no label vocabulary):
 *   - the claim that OWNS the anchor (the NEAREST claim) is the evidence
 *     holder — it is judged by the drift check;
 *   - a claim that owns NO anchor is blamed ONLY when it is the SUBJECT of
 *     the block (the block's own text names its file OUTSIDE the citation) or
 *     when NO claim backs the evidence at its cited range (fail-closed).
 *
 * THE SUBJECT: the block's own prose names the file (the path, the file name
 * or the symbol-like stem — `ExprNodeEvaluator`). A GENERIC word (`database`)
 * is never a subject: it is prose, not the name of the file the finding is
 * about (the fail-safe rule: a legitimate finding is NEVER downgraded).
 */
import { CITE_RE } from './finding-citations.js';
import { resolveCiteAbs } from './finding-cite-path.js';
import { matchLines, readSource } from './source-matcher.js';
import { citedLines } from './finding-line-range.js';
import type { AnchorAt } from './source-matcher-anchors.js';
import type { CiteMark } from './finding-cite-marks.js';

/** A name that can only be a FILE name (a separator, a dot or a code-like case). */
function isDistinctive(name: string): boolean {
  if (/[./\-_]/.test(name)) return true;
  return /[a-z][A-Z]/.test(name) || /^[A-Z][a-z]+[A-Z]/.test(name);
}

/** The names that can identify the subject file in the prose of a block. */
function subjectNames(rel: string): string[] {
  const base = rel.split('/').pop() ?? rel;
  const stem = base.replace(/\.[^.]+$/, '');
  return [rel, base, stem].filter((n) => n.length >= 4 && isDistinctive(n));
}

/** The prose of a block — its citations removed (a citation never names a subject). */
function proseOf(block: string): string {
  return block.replace(CITE_RE, ' ');
}

/**
 * True when the block's own text names the cited file (the claim is the SUBJECT).
 *
 * @param block - The text of the block (the finding)
 * @param rel - The cited file (workspace-relative)
 */
export function isSubjectClaim(block: string, rel: string): boolean {
  const prose = proseOf(block);
  return subjectNames(rel).some((n) => prose.includes(n));
}

/**
 * True when SOME claim backs the evidence at ITS OWN cited range.
 *
 * The evidence is the fenced code of the block; a claim backs it when the
 * claim's file holds the code INSIDE the range the claim cites.
 *
 * @param anchors - Every evidence anchor of the block
 * @param marks - The effective citation marks of the block
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve
 */
export function evidenceBacked(
  anchors: readonly AnchorAt[], marks: readonly CiteMark[],
  root: string, siblings: readonly string[],
): boolean {
  for (const mark of marks) {
    if (mark.kind !== 'claim') continue;
    const abs = resolveCiteAbs(root, mark.rel, siblings);
    if (!abs) continue;
    const src = readSource(abs);
    if (!src) continue;
    const cited = citedLines(mark.ranges);
    for (const a of anchors) {
      if (matchLines(src, a.anchor).some((line) => cited.has(line))) return true;
    }
  }
  return false;
}
