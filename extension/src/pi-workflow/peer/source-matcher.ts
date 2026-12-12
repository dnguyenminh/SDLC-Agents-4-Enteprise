/**
 * SA4E-445 fix #5 — find a QUOTED SPAN inside a real source file.
 *
 * The line-content check needs two things: the code spans a finding quotes
 * (its evidence) and the place where those spans live in the real file.
 *
 * The match is WHITESPACE-INSENSITIVE on purpose: a worker quotes
 * `.then(() => true).catch(() => false)` while the source splits it over
 * two lines — the quote must still be found. The stripped text keeps the
 * offset of every character, so the original line number is never lost.
 *
 * SA4E-450 — the ANCHORS (the quoted spans of a finding) moved to
 * `source-matcher-anchors.ts`: the inline anchors and the fenced anchors are
 * now two SEPARATE verdicts (the fenced code is the evidence). The union is
 * re-exported here so the existing callers keep working.
 */
import * as fs from 'node:fs';

/** Max file size read for the drift check (1.5 MB). */
const MAX_BYTES = 1_500_000;

/** The file content prepared for anchor matching. */
export interface Source {
  /** The whitespace-free file text (the anchor is matched against it). */
  stripped: string;
  /** The original offset of every stripped character. */
  offsets: number[];
  /** The original offset of every line start. */
  starts: number[];
}

/** Read the file as raw text + the whitespace-free form used for matching. */
export function readSource(abs: string): Source | null {
  let raw: string;
  try {
    if (fs.statSync(abs).size > MAX_BYTES) return null;
    raw = fs.readFileSync(abs, 'utf8');
  } catch { return null; }
  let stripped = '';
  const offsets: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (/\s/.test(raw[i]!)) continue;
    stripped += raw[i];
    offsets.push(i);
  }
  const starts = [0];
  for (let i = 0; i < raw.length; i++) if (raw[i] === '\n') starts.push(i + 1);
  return { stripped, offsets, starts };
}

/** The 1-based line of an original offset. */
export function lineAt(src: Source, offset: number): number {
  let lo = 0;
  let hi = src.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (src.starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** The lines of a file (empty when it cannot be read). */
export function fileLines(abs: string): string[] {
  try { return fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { return []; }
}

/** The lines of the file that contain the anchor. */
export function matchLines(src: Source, anchor: string): number[] {
  const needle = anchor.replace(/\s+/g, '');
  if (!needle) return [];
  const hits = new Set<number>();
  let from = 0;
  for (;;) {
    const at = src.stripped.indexOf(needle, from);
    if (at < 0) break;
    hits.add(lineAt(src, src.offsets[at]!));
    from = at + needle.length;
  }
  return [...hits];
}

// Re-exports from the anchor submodule (backward compatibility).
export { anchorsOf, fencedAnchors, inlineAnchors } from './source-matcher-anchors.js';
export type { AnchorAt } from './source-matcher-anchors.js';

// The SHORTHAND-tolerant match (a semantic quote of the cited line).
export { identifiersOf, matchesShorthand } from './source-matcher-subsequence.js';
