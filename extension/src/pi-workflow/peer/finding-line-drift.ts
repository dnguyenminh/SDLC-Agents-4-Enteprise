/**
 * SA4E-450 — the DRIFT verdict of one cited file.
 *
 * The verdict answers ONE question: does the cited line range really contain
 * the code the finding quotes?
 *
 *   - an anchor that is nowhere in the file  → the quote is FABRICATED;
 *   - an anchor that is elsewhere in the file  → the citation DRIFTED;
 *   - an anchor inside the cited range        → the citation is supported.
 *
 * The module lives apart from finding-line-content.ts so that BOTH the
 * "which anchors" decision (fenced vs inline) and the "which citation" decision
 * (the nearest one) stay readable — one concern per file.
 */
import { matchLines, type Source } from './source-matcher.js';

/** Y6: a line that is blank or a comment (never executable evidence). */
function isCommentOrBlankLine(line: string): boolean {
  return /^\s*(?:$|\/\/|\/\*|\*|\*\/|#)/.test(line);
}

/**
 * Y6: the reason a citation is fabricated.
 *
 * The code exists NOWHERE in the file ⇒ the worker invented it (a quote that
 * is merely missing from the cited range is a drift, not a fabrication).
 */
export function fabricatedReason(
  anchors: string[], cited: Set<number>, lines: string[], totalHits: number,
): string | undefined {
  if (anchors.length === 0 || totalHits > 0) return undefined;
  if (cited.size > 0 && [...cited].every((n) => isCommentOrBlankLine(lines[n - 1] ?? ''))) {
    return `cited line(s) are comments/blank and do not contain \`${anchors[0]}\``;
  }
  return `quoted code \`${anchors[0]}\` does not exist anywhere in this file`;
}

/** The drift verdict of one cited file (undefined = the citation is supported). */
export function findDrift(
  src: Source, anchors: string[], cited: Set<number>, lines: string[],
): string | undefined {
  let anchored = 0;
  let totalHits = 0;
  let drifted: string | undefined;
  for (const anchor of anchors) {
    const hits = matchLines(src, anchor);
    if (hits.length === 0) continue;
    totalHits += hits.length;
    if (hits.some((h) => cited.has(h))) { anchored++; continue; }
    drifted ??= `the cited line(s) do not contain \`${anchor}\` (found at line(s) ${hits.join(', ')})`;
  }
  return anchored === 0 ? (fabricatedReason(anchors, cited, lines, totalHits) ?? drifted) : undefined;
}
