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
import { matchesShorthand } from './source-matcher-subsequence.js';

/** Y6: a line that is blank or a comment (never executable evidence). */
function isCommentOrBlankLine(line: string): boolean {
  return /^\s*(?:$|\/\/|\/\*|\*|\*\/|#)/.test(line);
}

/** Y6: true when EVERY cited line is a comment or blank (never evidence). */
function citedIsCommentOnly(cited: Set<number>, lines: string[]): boolean {
  if (cited.size === 0) return false;
  return [...cited].every((n) => isCommentOrBlankLine(lines[n - 1] ?? ''));
}

/** The text of the cited lines (the range the quote must live in). */
function citedText(cited: Set<number>, lines: string[]): string {
  const out: string[] = [];
  for (const n of [...cited].sort((a, b) => a - b)) out.push(lines[n - 1] ?? '');
  return out.join('\n');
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
  if (citedIsCommentOnly(cited, lines)) {
    return `cited line(s) are comments/blank and do not contain \`${anchors[0]}\``;
  }
  return `quoted code \`${anchors[0]}\` does not exist anywhere in this file`;
}

/** The DRIFT message of an anchor that lives at another line of the file. */
function driftMessage(anchor: string, hits: number[]): string {
  return `the cited line(s) do not contain \`${anchor}\` (found at line(s) ${hits.join(', ')})`;
}

/**
 * The drift verdict of one cited file (undefined = the citation is supported).
 *
 * SA4E-445 P0-1 — the SHORTHAND FALLBACK: an anchor whose LITERAL form has
 * ZERO hits in the file is a SEMANTIC shorthand of the cited line
 * (`Object.keys(json).filter(py|px)` for the real
 * `Object.keys(json).filter(k => k.startsWith('py') || …)`). When the cited
 * line range holds the anchor's identifier sequence in the same order, the
 * citation is SUPPORTED (never fabricated).
 *
 * The literal rule stays the primary one:
 *   - a literal hit OUTSIDE the cited range keeps the DRIFT verdict;
 *   - the fallback NEVER looks outside the cited line range;
 *   - an anchor whose identifiers are not a subsequence of the cited range
 *     stays FABRICATED.
 */
export function findDrift(
  src: Source, anchors: string[], cited: Set<number>, lines: string[],
): string | undefined {
  let anchored = 0;
  let totalHits = 0;
  let drifted: string | undefined;
  const rangeText = citedText(cited, lines);
  const commentOnly = citedIsCommentOnly(cited, lines);
  for (const anchor of anchors) {
    const hits = matchLines(src, anchor);
    if (hits.length === 0) {
      if (!commentOnly && matchesShorthand(anchor, rangeText)) anchored++;
      continue;
    }
    totalHits += hits.length;
    if (hits.some((h) => cited.has(h))) { anchored++; continue; }
    drifted ??= driftMessage(anchor, hits);
  }
  return anchored === 0 ? (fabricatedReason(anchors, cited, lines, totalHits) ?? drifted) : undefined;
}
