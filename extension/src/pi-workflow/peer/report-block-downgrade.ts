/**
 * SA4E-445 — the BLOCK-level downgrade pass of the report sanitizer.
 *
 * A report is a tree of markdown blocks (heading → next heading/rule). This
 * module owns the block boundary math and the two marker downgrades:
 *   1. downgradeBlock — rewrite every verdict marker of one block;
 *   2. downgradeAncestors — rewrite the verdict-carrying headings ABOVE it.
 *
 * SA4E-450 — the MISSING-FILE pass (the note + the fabricated-row removal)
 * moved to `report-missing-citations-pass.ts` (one concern per file); the
 * shared constants stay here because every pass imports them.
 *
 * Re-exports from the citation submodule for backward compatibility.
 */
import { downgradeLine, hasVerdictMarker } from './report-verdict-marker.js';

// Re-exports from citation submodule for backward compatibility
export { citedFilesNotInLedger } from './citation/report-citation-parse.js';
export { downgradeUnreadCitations } from './citation/report-citation-ledger.js';
export { reportFilesNotInLedger } from './citation/report-citation-ledger.js';

  /**
 * A block boundary: a markdown heading or a horizontal rule. Everything from a
 * marker line up to the next boundary belongs to the SAME finding.
   */
const BLOCK_BOUNDARY = /^\s*(?:#{1,6}\s|---+|\*\*\*+|___+)/;

/** Index of the line that ends the block starting at `from` (exclusive). */
export function blockEnd(lines: readonly string[], from: number): number {
  let end = from + 1;
  while (end < lines.length && !BLOCK_BOUNDARY.test(lines[end]!)) end++;
  return end;
}

/** Index of the line that STARTS the block containing `from`. */
export function blockStart(lines: readonly string[], from: number): number {
  let start = from;
  while (start > 0 && !BLOCK_BOUNDARY.test(lines[start]!)) start--;
  return start;
}

/** Indices of the ancestor headings (above `from`) that carry a verdict marker. */
function ancestorVerdicts(lines: readonly string[], from: number): number[] {
  const out: number[] = [];
  // SA4E-454 dot 8.7.3 Muc 1: the ancestor walk starts at the heading level of
  // `from` ITSELF — a sibling at the SAME level (`### F-08` above `### F-09`) is
  // NOT an ancestor. The old `level = 7` made the first heading above (any level)
  // a candidate, so a failing `### F-09` dragged its sibling `### F-08` down with
  // it (live `22907abf`: 5 sibling pairs cross-contaminated).
  const fromHeading = /^(#{1,6})\s/.exec(lines[from] ?? '');
  let level = fromHeading ? fromHeading[1]!.length : 7;
  for (let j = from - 1; j >= 0; j--) {
    const h = /^(#{1,6})\s/.exec(lines[j]!);
    if (!h) continue;
    const lvl = h[1]!.length;
    if (lvl >= level) continue; // a sibling / deeper heading is not an ancestor
    level = lvl;
    if (hasVerdictMarker(lines[j]!)) out.push(j);
  }
  return out;
}

/** Downgrade every verdict marker of the block; returns how many were changed. */
export function downgradeBlock(out: string[], from: number, end: number, reason?: string): number {
  if (!reason) return 0;
  let downgraded = 0;
  for (let j = from; j < end; j++) {
    if (!hasVerdictMarker(out[j]!)) continue;
    out[j] = downgradeLine(out[j]!, reason);
    downgraded++;
  }
  return downgraded;
}

/** Downgrade the verdict-carrying ANCESTOR headings of one block. */
export function downgradeAncestors(lines: readonly string[], out: string[], start: number, reason: string): number {
  let downgraded = 0;
  for (const j of ancestorVerdicts(lines, start)) {
    if (!hasVerdictMarker(out[j]!)) continue;
    out[j] = downgradeLine(out[j]!, reason);
    downgraded++;
  }
  return downgraded;
}

/** A line that explicitly DENIES the file exists (a negative finding, not a fabrication). */
export const DENIAL_RE = /\b(?:REFUTED|does not exist|not exist|không tồn tại|failed\s+ENOENT|ENOENT|did not read|could not (?:open|read)|not accessible|OUT_OF_SCOPE)\b/i;
/**
 * A line that PROPOSES a file to be created (a refactor plan), not a citation.
 * LIVE EVIDENCE (2026-12-23): "Tách SQL … vào file helper (vd `migration-v6-sql.ts`)"
 * was labelled "FALSE worker claim — file not found" in the user's answer.
 */
// Unicode-aware boundaries: JS `\b` treats Vietnamese diacritics (ụ, ạ) as non-word.
export const PROPOSAL_RE = /(?<![\p{L}\p{N}])(?:new (?:file|module)|create (?:a |the )?(?:new )?(?:file|module)|extract(?:ed)? (?:into|to)|split (?:into|out)|move (?:it |them )?(?:into|to)|e\.g\.|for example|tách|tạo (?:file|module|mới)|file mới|ví dụ|vd)(?![\p{L}\p{N}])/iu;
/** SA4E-445 X4: a line already carrying a system note (idempotency). */
export const ALREADY_NOTED_RE = /\[SYSTEM-CHECK\s*[:]?\s*(?:UNVERIFIED|REMOVED|not read this session)\b/i;
