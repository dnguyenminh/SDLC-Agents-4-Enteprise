/**
 * SA4E-445 PHẦN 18 (`JJ23`) — the ANCHORS of a quoted code block.
 *
 * WHY
 * `checkQuotedCode` only checked that the quote appeared SOMEWHERE in the
 * window `[start_line - 2, end_line + 2]`. A worker that cited
 * `HarnessFetcher.ts:74-88` but quoted `L86–L90` was ACCEPTED — the quote was
 * 12 lines away from the cited range and the finding was a 100% false
 * positive (the real code sat at `L91–L93`, right below the quote).
 *
 * THE FIX: both ends of the quote are LOCKED. The first non-blank line of the
 * quote must sit within ±2 lines of `start_line` and the last non-blank line
 * within ±2 lines of `end_line`.
 *
 * The optional `NN: ` line-number prefix (added by `JJ24` to
 * `read_code_block`) is stripped before the comparison, so a quote copied
 * from a numbered read still matches.
 */
import type { StructuredFindingInput } from './models/structured-finding.js';

/** The optional line-number prefix of a quoted line (`86: `). */
const LINE_PREFIX_RE = /^\s*\d+:\s?/;

/** The tolerance of the two anchors (lines). */
export const QUOTE_ANCHOR_TOLERANCE = 2;

/** Normalize whitespace (and drop the optional line-number prefix). */
export function normalizeQuotedText(text: string): string {
  return text
    .split('\n')
    .map((l) => l.replace(LINE_PREFIX_RE, ''))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The normalized window of a file range + the line of every piece. */
interface NormalizedWindow {
  text: string;
  lineNumbers: number[];
  starts: number[];
}

/** Build the normalized text of a line range (the line map inside it). */
function buildWindow(lines: string[], winStart: number, winEnd: number): NormalizedWindow {
  const lineNumbers: number[] = [];
  const starts: number[] = [];
  let text = '';
  for (let i = winStart; i < winEnd; i++) {
    const piece = normalizeQuotedText(lines[i] ?? '');
    if (piece.length === 0) continue;
    if (text.length > 0) text += ' ';
    starts.push(text.length);
    lineNumbers.push(i + 1);
    text += piece;
  }
  return { text, lineNumbers, starts };
}

/** The index of the line piece that holds the normalized offset `at`. */
function pieceAt(starts: number[], at: number): number {
  let idx = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i]! <= at) idx = i;
  }
  return idx;
}

/** The 1-based first / last line of the quote inside the file. */
export function quoteAnchors(
  lines: string[],
  quote: string,
  from: number,
  to: number,
): { first: number; last: number } | undefined {
  const needle = normalizeQuotedText(quote);
  if (needle.length === 0) return undefined;
  const winStart = Math.max(0, from - 2);
  const winEnd = Math.min(lines.length, to + 2);
  const win = buildWindow(lines, winStart, winEnd);
  const at = win.text.indexOf(needle);
  if (at < 0) return undefined;
  const firstIdx = pieceAt(win.starts, at);
  const lastIdx = pieceAt(win.starts, at + needle.length - 1);
  return { first: win.lineNumbers[firstIdx]!, last: win.lineNumbers[lastIdx]! };
}

/** The rejection reason of a quote that is not anchored at `start_line`. */
function firstAnchorReason(anchor: number, input: StructuredFindingInput): string {
  return `REJECTED: quoted_code starts at line ${anchor} of ${input.file_path} but start_line is ${input.start_line} — cite the lines you actually quoted (±${QUOTE_ANCHOR_TOLERANCE}).`;
}

/** The rejection reason of a quote that is not anchored at `end_line`. */
function lastAnchorReason(anchor: number, input: StructuredFindingInput): string {
  return `REJECTED: quoted_code ends at line ${anchor} of ${input.file_path} but end_line is ${input.end_line} — cite the lines you actually quoted (±${QUOTE_ANCHOR_TOLERANCE}).`;
}

/**
 * Check that the quote is anchored at BOTH ends of the cited range (±2 lines).
 * @returns the rejection reason, or undefined when the quote is anchored.
 */
export function checkQuoteAnchors(lines: string[], input: StructuredFindingInput): string | undefined {
  const anchors = quoteAnchors(lines, input.quoted_code, input.start_line - 1, input.end_line);
  if (!anchors) return undefined;
  const tol = QUOTE_ANCHOR_TOLERANCE;
  if (anchors.first < input.start_line - tol || anchors.first > input.start_line + tol) {
    return firstAnchorReason(anchors.first, input);
  }
  if (anchors.last < input.end_line - tol || anchors.last > input.end_line + tol) {
    return lastAnchorReason(anchors.last, input);
  }
  return undefined;
}
