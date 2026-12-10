/**
 * SA4E-450 — the citation MARKS of a text: every `file:line` citation with
 * the line it sits on.
 *
 * WHY: one block may cite SEVERAL files (a real citation next to a fabricated
 * one — the AC-450-6 replay). The quoted code belongs to ONE of them ⇒ the
 * drift verdict must be attributed to the citation NEAREST to the code, never
 * to the first one (that would label a REAL finding as fabricated).
 *
 * The parsing is the ONE parser of the repo (finding-citations.ts) — only the
 * line index and the KIND are added here, so the two views can never drift
 * apart.
 *
 * SA4E-450 — the KIND (CLAIM / REFERENCE) is read from the label of the
 * citation's own line (finding-cite-claims.ts): a REFERENCE (a `Ghi chú:`
 * note) never owns an anchor and is never blamed.
 */
import { CITE_RE, cleanFile, parseRanges, type Range } from './finding-citations.js';
import { citeKindOf, type CiteKind } from './finding-cite-claims.js';

/** One `file:line` citation + the line it sits on. */
export interface CiteMark {
  /** The cited file (workspace-relative). */
  rel: string;
  /** The cited line ranges. */
  ranges: Range[];
  /** The 0-based line index of the citation. */
  line: number;
  /**
   * SA4E-450 — the kind of the citation: a CLAIM (the subject of the finding)
   * or a REFERENCE (a note that never owns an anchor and is never blamed).
   */
  kind: CiteKind;
}

/** The offset of the start of every line of the text. */
function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

/** The 0-based line of an offset (the last start that is not after it). */
function lineOf(starts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Every citation of the text with the line it sits on. */
export function citeMarksOf(text: string): CiteMark[] {
  const out: CiteMark[] = [];
  const starts = lineStartsOf(text);
  for (const m of text.matchAll(CITE_RE)) {
    const ranges = parseRanges(m[2]!);
    if (ranges.length === 0) continue;
    const line = lineOf(starts, m.index ?? 0);
    const head = text.slice(starts[line] ?? 0, m.index ?? 0);
    out.push({ rel: cleanFile(m[1]!), ranges, line, kind: citeKindOf(head) });
  }
  return out;
}
