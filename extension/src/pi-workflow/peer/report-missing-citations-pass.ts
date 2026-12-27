/**
 * SA4E-445 — the MISSING-FILE pass of the report sanitizer.
 *
 * Every line that cites a repo file that does NOT exist on disk is labelled
 * IN-BAND (the line is never deleted — it carries the report's content) and
 * its block + its verdict-carrying ancestors are downgraded.
 *
 * SA4E-450 — the pass moved here from `report-block-downgrade.ts` (one
 * concern per file): the block math + the marker downgrade stay in that
 * module, the missing-file policy lives here.
 */
import {
  ALREADY_NOTED_RE, DENIAL_RE, PROPOSAL_RE, blockEnd, blockStart, downgradeAncestors, downgradeBlock,
} from './report-block-downgrade.js';
import { missingFileNote, missingRepoFiles, repoFilesOf } from './report-missing-files.js';
import { missingBareFiles, missingBareFilesWithoutLine } from './report-missing-bare-files.js';
import { missingPathGlobNote, missingPathGlobs } from './report-missing-path-globs.js';
import { fileExists } from './finding-verify-scan.js';
import { planSectionMask } from './report-proposal-context.js';

/** A markdown table row (used to replace a fabricated row instead of noting it). */
const TABLE_ROW_RE = /^\s*\|.*\|\s*$/;
/** A markdown table divider (`|---|`). */
const TABLE_DIVIDER_RE = /^\s*\|[\s:|-]+\|?\s*$/;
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
const NON_FINDING_SECTION_RE = /\b(?:recommended\s+next\s+action|next\s+steps?|diagnosis|summary|conclusion|khuyến\s*nghị|kết\s*luận)\b/i;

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
  // SA4E-454 dot 8.2 Muc 3c: a TABLE row's downgrade NEVER crosses rows —
  // the blank-line block of blockStart/blockEnd spans the whole table, which
  // downgraded the REAL finding on the NEXT row (F-29's fake took F-35 down).
  // The row itself is the block; ancestors (the verdict heading) still fall.
  return downgradeBlock(out, i, i + 1, missing[0]) + downgradeAncestors(lines, out, i, missing[0]);
}

/** A denial (negative finding) or a proposal of a NEW file — never a missing-file claim. */
function isExemptLine(line: string): boolean {
  return DENIAL_RE.test(line) || PROPOSAL_RE.test(line);
}
/** SA4E-445 X4: handle a fabricated/mixed TABLE row citing a missing file. */
export function downgradeMissingCitations(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (ALREADY_NOTED_RE.test(out[i]!)) continue; // X4: never double-note
    const missing = missingRepoFiles(lines[i]!, root);
    if (missing.length === 0 || isExemptLine(lines[i]!)) continue;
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
  downgraded += labelMissingBareFileNames(lines, out, root);
  downgraded += labelMissingPathGlobs(lines, out, root);
  return downgraded;
}

/**
 * SA4E-445 UAT-7e010c33 (U2) — the BARE file name WITHOUT a `:line`.
 *
 * LIVE EVIDENCE (session `7e010c33`): the gap section named
 * `zod-version-guard.ts` (only `zod-version-guard.test.ts` exists) — the old
 * regex required `:digits` ⇒ the name escaped EVERY pass. The label is SOFT
 * and IN-BAND: the line is never deleted, no verdict marker is touched.
 */
export function labelMissingBareFileNames(lines: readonly string[], out: string[], root: string): number {
  let labelled = 0;
  // SA4E-445 (session 01a2a83a): a name in a PLAN section is a file to create.
  const plan = planSectionMask(lines);
  for (let i = 0; i < lines.length; i++) {
    if (!out[i]!.trim() || ALREADY_NOTED_RE.test(out[i]!)) continue;
    if (plan[i] || isExemptLine(lines[i]!)) continue;
    const missing = missingBareFilesWithoutLine(lines[i]!, root);
    if (missing.length === 0) continue;
    out[i] = `${out[i]} ${missingFileNote(missing)}`;
    labelled++;
  }
  return labelled;
}

/**
 * SA4E-445 UAT-7e010c33 (U2) — the path GLOB that names NO directory on disk
 * (`db/migrations/**`). The label is SOFT and IN-BAND (never a deletion).
 */
export function labelMissingPathGlobs(lines: readonly string[], out: string[], root: string): number {
  let labelled = 0;
  const plan = planSectionMask(lines); // a glob in a PLAN section is a target layout
  for (let i = 0; i < lines.length; i++) {
    if (!out[i]!.trim() || ALREADY_NOTED_RE.test(out[i]!)) continue;
    if (plan[i] || isExemptLine(lines[i]!)) continue;
    const missing = missingPathGlobs(lines[i]!, root);
    if (missing.length === 0) continue;
    out[i] = `${out[i]} ${missingPathGlobNote(missing)}`;
    labelled++;
  }
  return labelled;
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
    if (isExemptLine(lines[i]!)) continue;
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
