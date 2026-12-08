/**
 * SA4E-445 — the BLOCK-level downgrade pass of the report sanitizer.
 *
 * A report is a tree of markdown blocks (heading → next heading/rule). This
 * module owns the block boundary math and the two downgrade passes:
 *   1. downgradeBlock — rewrite every verdict marker of one block;
 *   2. downgradeMissingCitations — attach the system note (or replace a
 *      fabricated table row) wherever a line cites a repo file that does not
 *      exist, then downgrade the block + its verdict-carrying ancestors.
 *
 * (Split out of report-sanitize.ts — one concern per file, ≤200 lines/file.)
 *
 * Re-exports from citation submodule for backward compatibility.
 */
import { downgradeLine, hasVerdictMarker } from './report-verdict-marker.js';
import { missingFileNote, missingRepoFiles, repoFilesOf } from './report-missing-files.js';
import { missingBareFiles } from './report-missing-bare-files.js';
import { fileExists } from './finding-verify-scan.js';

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
  let level = 7;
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
/** A markdown table row (used to replace a fabricated row instead of noting it). */
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;
/** A markdown table divider (`|---|`). */
const TABLE_DIVIDER_RE = /^\s*\|[\s:|-]+\|?\s*$/;
/** SA4E-445 X4: a line already carrying a system note (idempotency). */
export const ALREADY_NOTED_RE = /\[SYSTEM-CHECK\s*[:]?\s*(?:UNVERIFIED|REMOVED|not read this session)\b/i;
/** SA4E-445 X4: a finding sub-heading (`### **T-221 — ...**`, `### Finding #3`). */
const FINDING_HEADING_RE = /^#{2,6}\s+\S/;
/** SA4E-445 X4: a heading that actually looks like a fabricated FINDING (not a plain section). */
const FINDING_LIKE_RE = /\b(?:T-\d+|Finding\s*#?\d|Bug\s*#?\d|CONFIRMED|CÓ THẬT|VERIFIED|UNVERIFIED)\b/i;
/** SA4E-445 AA7: sections that are NOT findings — they are NEVER removed as a
 * "fabricated finding", even when they cite a path that does not exist.
 *
 * LIVE EVIDENCE: the sanitizer deleted the whole `## ✅ Recommended next
 * action` section because it cited the elided path `backend/src/.../jwt.ts`.
 */
const NON_FINDING_SECTION_RE = /\b(?:recommended\s+next\s+action|next\s+steps?|diagnosis|summary|conclusion|khuyến\s*nghị|kết\s+luận)\b/i;

/** True when the heading names a NON-finding section (never removed). */
function isNonFindingSection(heading: string): boolean {
  return NON_FINDING_SECTION_RE.test(heading);
}

/** SA4E-445 U6/W4/X4 — downgrade every verdict that shares a block with a
 * citation whose file does not exist, and attach the system note at the
 * citation line. Idempotent: a line already noted is never noted twice.
 */
function handleMissingTableRow(lines: readonly string[], out: string[], i: number, root: string, missing: string[]): number {
  const hasReal = repoFilesOf(lines[i]!).some((f) => fileExists(root, f));
  if (!hasReal) {
    out[i] = `[SYSTEM-CHECK REMOVED — fabricated row citing missing file: ${missing[0]}]`;
    return 1;
  }
  out[i] = `${out[i]} ${missingFileNote(missing)}`;
  const start = blockStart(lines, i);
  return downgradeBlock(out, start, blockEnd(lines, start), missing[0]) + downgradeAncestors(lines, out, start, missing[0]);
}

/** SA4E-445 X4: handle a fabricated/mixed TABLE row citing a missing file. */
export function downgradeMissingCitations(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (ALREADY_NOTED_RE.test(out[i]!)) continue; // X4: never double-note
    const missing = missingRepoFiles(lines[i]!, root);
    if (missing.length === 0 || DENIAL_RE.test(lines[i]!)) continue;
    if (TABLE_ROW_RE.test(lines[i]!) && !TABLE_DIVIDER_RE.test(lines[i]!)) {
      downgraded += handleMissingTableRow(lines, out, i, root, missing);
      continue;
    }
    downgraded += removeFabricatedHeading(lines, out, i, root, missing.join(', '));
    out[i] = `${out[i]} ${missingFileNote(missing)}`;
    const start = blockStart(lines, i);
    downgraded += downgradeBlock(out, start, blockEnd(lines, start), missing[0]) + downgradeAncestors(lines, out, start, missing[0]);
  }
  downgraded += downgradeBareFileCitations(lines, out, root);
  return downgraded;
}

/**
 * SA4E-445 Vòng 6.2 (HM3) — the SOFT label for a BARE file name that exists
 * NOWHERE in the workspace.
 *
 * The bare citation (`screenplay.expression.ts:95-240`) is NEVER removed: the
 * line carries useful content (e.g. the "SCOPE CLEAN" table row of the live
 * report). The line is labelled + its block and its verdict-carrying ancestors
 * are downgraded — the old full-path behaviour (replace the table row / drop
 * the heading) is kept for the FULL paths.
 */
export function downgradeBareFileCitations(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!out[i]!.trim() || ALREADY_NOTED_RE.test(out[i]!)) continue;
    if (DENIAL_RE.test(lines[i]!)) continue;
    const missing = missingBareFiles(lines[i]!, root);
    if (missing.length === 0) continue;
    out[i] = `${out[i]} ${missingFileNote(missing)}`;
    const start = blockStart(lines, i);
    downgraded += downgradeBlock(out, start, blockEnd(lines, start), missing[0]) + downgradeAncestors(lines, out, start, missing[0]);
  }
  return downgraded;
}

/** Remove a whole fabricated finding heading block; returns lines removed. */
function removeFabricatedHeading(lines: readonly string[], out: string[], i: number, root: string, reason: string): number {
  const start = blockStart(lines, i);
  const end = blockEnd(lines, start);
  if (start >= end || !FINDING_HEADING_RE.test(lines[start]!)) return 0;
  // SA4E-445 AA7: a NON-finding section (next action / summary / conclusion)
  // is never removed — it carries the report's advice, not a fabricated bug.
  if (isNonFindingSection(lines[start]!)) return 0;
  // Only a heading that looks like a FINDING (T-xxx / Finding #N / a verdict) is
  // removed — a plain section heading (e.g. "## Report") is never fabricated data.
  if (!FINDING_LIKE_RE.test(lines.slice(start, end).join('\n'))) return 0;
  const hasReal = repoFilesOf(lines.slice(start, end).join('\n')).some((f) => fileExists(root, f));
  if (hasReal) return 0;
  out[start] = `> [SYSTEM-CHECK REMOVED — fabricated finding "${lines[start]!.replace(/^#+\s*/, '').trim()}" citing missing file(s): ${reason}]`;
  for (let k = start + 1; k < end; k++) out[k] = '';
  return 1 + downgradeAncestors(lines, out, start, reason);
}

export { isNonFindingSection };