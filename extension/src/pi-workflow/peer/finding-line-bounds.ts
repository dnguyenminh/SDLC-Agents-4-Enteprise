/**
 * SA4E-445 fix #5 — the BOUNDS check of a cited line range.
 *
 * A cited `file:12-20` is only real when the file has at least 20 lines
 * (the live UAT of 2026-11-26: "line 200-265 of a 36-line file").
 *
 * The check lives apart from finding-line-content.ts so that BOTH the
 * "does the file hold the quote" decision (content) and the "does the file
 * hold the line" decision (bounds) stay readable — one concern per file.
 * The public API of `finding-line-content.ts` re-exports it unchanged.
 */
import * as fs from 'node:fs';
import { citesOf } from './finding-citations.js';
import { resolveCiteAbs } from './finding-cite-path.js';

/** The bound check of one cited file. */
export interface BoundCheck {
  /** `path:end-line` — the citation that does not fit the file. */
  ref: string;
  /** False when the cited line is beyond the end of the file. */
  found: boolean;
}

/** Number of lines in a file (0 when unreadable; a trailing newline is not a line). */
function countLines(abs: string): number {
  try {
    const parts = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
    return parts.length;
  } catch { return 0; }
}

/**
 * Line-aware bound checks: a cited `file:start-end` is only real when the
 * file has at least `end` lines.
 *
 * @param text - The finding text
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve (a bare name is disambiguated
 *   by their folder — SA4E-445 vá 4 (P2))
 */
export function checkLineBounds(
  text: string, root: string, siblings: readonly string[] = [],
): BoundCheck[] {
  const out: BoundCheck[] = [];
  for (const cite of citesOf(text)) {
    const abs = resolveCiteAbs(root, cite.rel, siblings);
    if (!abs) continue;
    const end = Math.max(...cite.ranges.map((r) => r.end));
    out.push({ ref: `${cite.rel}:${end}`, found: countLines(abs) >= end });
  }
  return out;
}
