/**
 * SA4E-445 — report sanitizer (hard enforcement of the system-check).
 *
 * A coordinator (small model) may tag a finding CONFIRMED even when its
 * citation is fabricated (file/line does not exist) and the recall marker said
 * UNVERIFIED. This deterministic pass re-checks every CONFIRMED block against
 * the REAL workspace and DOWNGRADES it to UNVERIFIED when a cited file/symbol
 * does not verify — the model cannot get away with a fabricated CONFIRMED.
 *
 * SA4E-445 D5 (UAT 2026-11-26 — the real coordinator report):
 * the marker is NOT always the bracketed `[CONFIRMED]` tag. The report that
 * shipped used the heading form and put the evidence on the NEXT line:
 *
 *   ### CONFIRMED — #3: Negotiation retry cap = 4
 *   - Round-2 verdict: CONFIRMED
 *   - Evidence: backend/src/agent/negotiation/negotiation-constants.ts:8 → …
 *
 * A line-local, bracket-only check therefore caught NOTHING. The sanitizer now
 * recognises every CONFIRMED token, verifies the WHOLE BLOCK and downgrades
 * EVERY marker of a block whose citation does not verify.
 *
 * SA4E-445 fix #2 (UAT 2026-11-26, tab 8cae5559) — the title-case marker was
 * never checked (case-SENSITIVE token) and a CONFIRMED claim was only checked
 * for the EXISTENCE of its citation, never for the TRUTH of the claim (now
 * `checkInjectionClaim`, see injection-claim-check.ts).
 *
 * SA4E-445 fix #5 (UAT 2026-11-26) — a cited file:line existed but its CONTENT
 * did not support the claim (the code had moved): the cited LINE RANGE is now
 * re-checked against the quoted evidence (finding-line-content.ts).
 *
 * SA4E-445 U6/W4 (UAT 2026-11-28, msg[233]) — the Vietnamese assertion
 * `CÓ THẬT` was invisible to the English-only marker, a finding under a
 * SUB-heading was outside the parent block, and a report WITHOUT any verdict
 * marker (a fabricated `FP` table) escaped the check entirely. The missing-
 * citation pass (report-missing-citations-pass.ts) now ALWAYS runs.
 *
 * SA4E-450 (the live r15 report — 4 fabricated coordinator findings):
 * the CONFIRMED-SCOPE pass (report-confirmed-pass.ts) verifies EVERY block of
 * a verdict-marker heading (F-01..F-04 sat under ONE `[CONFIRMED]` heading),
 * labels the failing block IN-BAND and downgrades the shared heading.
 */
import { hasVerdictMarker } from './report-verdict-marker.js';
import { blockEnd, downgradeAncestors, downgradeBlock } from './report-block-downgrade.js';
import { downgradeMissingCitations } from './report-missing-citations-pass.js';
import { downgradeMissingGapSymbols } from './report-missing-gap-symbols.js';
import { downgradeUnknownKbIds } from './report-unknown-kb-ids.js';
import { addSystemChecks } from './report-sanitize-system-checks.js';
import { downgradeConfirmedScopes } from './report-confirmed-pass.js';
import { downgradeExecutionProof } from './report-execution-proof-pass.js';
import { downgradePartialReadClaims } from './report-coverage-proof-pass.js';
import { blockFailure } from './report-block-verdict.js';
import { trySubsectionRescue } from './report-subsection-anchor.js';
import { ANCHOR_CITATION_RE, demoteUnanchoredVerdicts, isUnanchoredVerdict } from './report-verdict-anchor.js';

/** A verdict-marker HEADING — the confirmed-scope pass owns it. */
function isVerdictHeading(line: string): boolean {
  return /^(#{1,6})\s/.test(line) && hasVerdictMarker(line);
}

/** A markdown table divider (`|---|`). */
const TABLE_DIVIDER_RE = /^\|[\s:|-]+\|$/;

/**
 * SA4E-454 dot 8.2 Muc 3c: a TABLE row's block is THE ROW ITSELF — the
 * heading/blank-line block math spanned the WHOLE table and downgraded the
 * real finding on the next row (F-29's fake took F-35 down).
 */
function markerBlockEnd(lines: readonly string[], i: number): number {
  const line = lines[i]!.trim();
  if (line.startsWith('|') && !TABLE_DIVIDER_RE.test(line)) return i + 1;
  return blockEnd(lines, i);
}

/**
 * SA4E-454 dot 8 (UAT dogfood #2): the citation of a finding often lives on
 * the NON-verdict heading DIRECTLY ABOVE the marker line
 * (`### #658566 | … | extension/src/checksum.ts:77-81` then
 * `**[CONFIRMED] F-01 …**`). Returns i-1 for that shape, else i.
 */
function headingWithCitationAbove(lines: readonly string[], i: number): number {
  if (i > 0 && /^#{1,6}\s/.test(lines[i - 1]!) && !hasVerdictMarker(lines[i - 1]!)) return i - 1;
  return i;
}

/**
 * SA4E-454 dot 8: when the block verifies ONLY thanks to the heading's
 * citation, attach that citation INLINE to the marker line so the frozen I2
 * window (line + next 2) sees the anchor — `demoteUnanchoredVerdicts` and the
 * gate then both pass. No-op when the window is already anchored.
 */
function attachHeadingAnchor(lines: readonly string[], out: string[], i: number, above: number): void {
  if (above === i) return;
  const cite = ANCHOR_CITATION_RE.exec(lines[above]!);
  if (!cite || !isUnanchoredVerdict(out, i)) return;
  out[i] = `${out[i]} (\`${cite[0]}\`)`;
}

/** Re-verify every CONFIRMED block; downgrade the ones with a bad citation. */
function downgradeMarkerBlocks(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!hasVerdictMarker(lines[i]!)) continue;
    if (isVerdictHeading(lines[i]!)) continue; // SA4E-450: the scope pass owns it
    const end = markerBlockEnd(lines, i);
    // SA4E-454 dot 8: include the heading above in the VERIFIED text — a real
    // finding whose file:line sits on that heading must NOT be downgraded.
    const above = headingWithCitationAbove(lines, i);
    let failure = blockFailure(lines.slice(above, end).join('\n'), root);
    // SA4E-454 dot 8.5 Muc 6: a marker bullet whose `###` subsection verifies
    // on disk is a HOST-VERIFIED finding — anchor it inline, never downgrade.
    if (failure && trySubsectionRescue(lines, out, i, end, root)) { i = end - 1; continue; }
    if (!failure) { attachHeadingAnchor(lines, out, i, above); continue; }
    downgraded += downgradeBlock(out, i, end, failure.reason);
    downgraded += downgradeAncestors(lines, out, i, failure.reason);
    i = end - 1;
  }
  return downgraded;
}

/** SA4E-445 X4: append a warning to a "✅ VERIFIED / N confirmed bugs" header. */
function flagSummaryHeader(text: string, downgraded: number): string {
  return text
    .split('\n')
    .map((line) => (/✅\s*VERIFIED|\b\d+\s+confirmed\s+bugs?\b/i.test(line) && !/\[SYSTEM-CHECK/i.test(line)
      ? `${line} [SYSTEM-CHECK: ${downgraded} fabricated citation(s)/block(s) removed or downgraded]`
      : line))
    .join('\n');
}

/** The POINTER passes: the unknown KB id + the invented GAP symbols. */
function downgradePointers(lines: readonly string[], out: string[], root: string, sessionId?: string): number {
  // SA4E-445 Vòng 6.2 (HM3): a KB id that is in NO row of the session's
  // findings index is a fabricated pointer — label the line + downgrade it.
  let downgraded = downgradeUnknownKbIds(lines, out, root, sessionId);
  // SA4E-445 UAT-7e010c33 (U3): the INVENTED symbols of a GAP section. The
  // pass runs LAST so it never overwrites the canonical note of the other
  // passes and never touches a line outside a gap section (AC-450-5).
  downgraded += downgradeMissingGapSymbols(lines, out, root);
  return downgraded;
}

/** Run every downgrade pass of the sanitizer; returns how many markers changed. */
function runDowngradePasses(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  // SA4E-445 W4: always run every pass (even without a [CONFIRMED] marker).
  // The VERDICT-MARKER pass runs FIRST: a marker must be rewritten while the
  // line still carries it (the system note appended later makes the line read
  // as a negated claim — "verified: … UNVERIFIED" — never downgraded).
  let downgraded = downgradeMarkerBlocks(lines, out, root);
  // SA4E-450: the MISSING-FILE pass runs next — its note is the canonical
  // label of a fabricated citation ("file not found: …"); the scope pass then
  // labels only what is still unlabelled (a DRIFT).
  downgraded += downgradeMissingCitations(lines, out, root);
  // SA4E-450 S3/S4: the CONFIRMED scope (a verdict heading + every block of
  // it) is verified block by block. It runs LAST so it never overwrites the
  // canonical note of the missing-file pass.
  downgraded += downgradeConfirmedScopes(lines, out, root);
  downgraded += downgradePointers(lines, out, root, sessionId);
  // SA4E-454 M2 (H3/H4): the two EVIDENCE gates run LAST (they append a soft
  // in-band note to the working copy and skip every line an earlier pass
  // already labelled — the canonical notes of the other passes stay intact).
  downgraded += downgradeExecutionProof(lines, out, root, sessionId);
  downgraded += downgradePartialReadClaims(lines, out, root, sessionId);
  return downgraded;
}

/** The final text: the in-band system checks + the summary-header warning. */
function finalizeText(text: string, downgraded: number, root: string, sessionId?: string): string {
  // SA4E-445 P18 (JJ16): cross-reference scope descriptions with verified reads
  // addSystemChecks returns the text with SYSTEM-CHECK labels added in-band;
  // the original sentences are never removed.
  const checked = addSystemChecks(text, root, sessionId ?? undefined);
  return downgraded > 0 ? flagSummaryHeader(checked, downgraded) : checked;
}

/** Downgrade every verdict-marker block; returns how many markers changed. */
export function sanitizeReport(text: string, workspaceRoot: string, sessionId?: string): { text: string; downgraded: number } {
  if (!text) return { text, downgraded: 0 };
  const lines = text.split('\n');
  const out = [...lines];
  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);
  const body = downgraded > 0 ? flagSummaryHeader(out.join('\n'), downgraded) : out.join('\n');
  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };
}

// Re-export for backward compatibility
export { addSystemChecks } from './report-sanitize-system-checks.js';
