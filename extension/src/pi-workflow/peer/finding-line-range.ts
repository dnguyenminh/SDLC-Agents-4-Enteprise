/**
 * SA4E-445 fix #5 — the helpers of a CITED LINE RANGE.
 *
 * WHY a separate module: the line-content check owns the VERDICT (which
 * citation drifts); the range helpers own the ARITHMETIC of a range (the
 * covered line numbers, the label of the range). One concern per file keeps
 * every file inside the repo standard (≤200 lines/file, ≤20 lines/function).
 */
import type { Range } from './finding-citations.js';

/** Max lines a single cited range may cover (a cited range must stay cheap). */
const MAX_RANGE_SPAN = 2000;

/** Every line number covered by the cited ranges (a huge range is clamped). */
export function citedLines(ranges: Range[]): Set<number> {
  const out = new Set<number>();
  for (const r of ranges) {
    const end = Math.min(r.end, r.start + MAX_RANGE_SPAN);
    for (let n = r.start; n <= end; n++) out.add(n);
  }
  return out;
}

/** `104-105` / `84,108,120` — the citation label. */
export function label(ranges: Range[]): string {
  return ranges.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`)).join(',');
}
