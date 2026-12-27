/**
 * SA4E-445 — report sanitizer (hard enforcement of the system-check).
 *
 * A coordinator (small model) may tag a finding CONFIRMED even when its
 * citation is fabricated — this deterministic pipeline re-checks every claim
 * against the REAL workspace and downgrades what does not verify. The pass
 * catalogue (one concern per file): marker blocks, missing citations,
 * confirmed scopes, unknown KB ids, gap symbols, execution/coverage proofs
 * and — dot 8.5.1 — REFUTED resurrection, severity inflation and the English
 * meta-preamble cutter. SA4E-450 rules are NEVER relaxed here.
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
import { downgradeRefutedFindings } from './report-refuted-findings.js';
import { downgradeSeverityFidelity } from './report-severity-fidelity.js';
import { stripMetaPreamble } from './report-meta-preamble.js';
import { ANCHOR_CITATION_RE, demoteUnanchoredVerdicts, isNegatedVerdictLine, isUnanchoredVerdict } from './report-verdict-anchor.js';

/** A verdict-marker HEADING — the confirmed-scope pass owns it. */
function isVerdictHeading(line: string): boolean {
  return /^(#{1,6})\s/.test(line) && hasVerdictMarker(line);
}

/** A markdown table divider (`|---|`). */
const TABLE_DIVIDER_RE = /^\|[\s:|-]+\|$/;

/** A list item (bullet or numbered) — captures leading whitespace. */
const LIST_ITEM_RE = /^([ \t]*)(?:[-*+]|\d+[.)])\s+/;

/**
 * SA4E-454 dot 8.2 Muc 3c: a TABLE row's block is THE ROW ITSELF — the
 * heading/blank-line block math spanned the WHOLE table and downgraded the
 * real finding on the next row (F-29's fake took F-35 down).
 *
 * SA4E-454 hotfix: isolate marker blocks per bullet/numbered finding —
 * stop cross-contamination of system-check downgrade between sibling findings
 * in the same section (e.g., F-15..F-20 bullets).
 */
function markerBlockEnd(lines: readonly string[], i: number): number {
  const line = lines[i]!.trim();
  if (line.startsWith('|') && !TABLE_DIVIDER_RE.test(line)) return i + 1;
  const limit = blockEnd(lines, i);
  const m = LIST_ITEM_RE.exec(lines[i]!);
  if (!m) return limit;
  const baseIndent = m[1]!.length;
  let end = i + 1;
  while (end < limit) {
    const nxt = lines[end]!;
    const nm = LIST_ITEM_RE.exec(nxt);
    if (nm && nm[1]!.length <= baseIndent) break;
    if (hasVerdictMarker(nxt)) break;
    end++;
  }
  return end;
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
    if (isNegatedVerdictLine(lines[i]!)) continue; // dot 8.7: a pure DENIAL is not a claim (SA4E-450 claims stay strict)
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

/** The SA4E-450 verdict/citation/scope passes (the canonical downgrade order). */
function runCorePasses(lines: readonly string[], out: string[], root: string, sessionId?: string): number {
  // The VERDICT-MARKER pass runs FIRST: a marker must be rewritten while the
  // line still carries it (the note appended later reads as a negated claim).
  let downgraded = downgradeMarkerBlocks(lines, out, root);
  // SA4E-450: the MISSING-FILE pass labels a fabricated citation canonically;
  // the CONFIRMED-scope pass then labels only what is still unlabelled.
  downgraded += downgradeMissingCitations(lines, out, root);
  downgraded += downgradeConfirmedScopes(lines, out, root);
  return downgraded;
}

/** The POINTER + EVIDENCE + FIDELITY passes (in-band labels, run after the core). */
function runPointerAndFidelityPasses(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  let downgraded = downgradePointers(lines, out, root, sessionId);
  // SA4E-454 M2 (H3/H4): the two EVIDENCE gates run LAST (they append a soft
  // in-band note to the working copy and skip every line an earlier pass
  // already labelled — the canonical notes of the other passes stay intact).
  downgraded += downgradeExecutionProof(lines, out, root, sessionId);
  downgraded += downgradePartialReadClaims(lines, out, root, sessionId);
  // SA4E-454 dot 8.5.1 Muc 2B/2C: the fidelity gates (REFUTED resurrection +
  // severity inflation) run LAST — they only label what earlier passes left.
  downgraded += downgradeRefutedFindings(lines, out, root, sessionId);
  downgraded += downgradeSeverityFidelity(lines, out, root, sessionId);
  return downgraded;
}

/** Run every downgrade pass of the sanitizer; returns how many markers changed. */
function runDowngradePasses(
  lines: readonly string[], out: string[], root: string, sessionId?: string,
): number {
  // SA4E-445 W4: always run every pass (even without a [CONFIRMED] marker).
  let downgraded = runCorePasses(lines, out, root, sessionId);
  downgraded += runPointerAndFidelityPasses(lines, out, root, sessionId);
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
  // SA4E-454 dot 8.5.1 Muc 3: the English meta-preamble is cut FIRST (it is
  // thinking leakage above the report heading — never report content).
  const stripped = stripMetaPreamble(text);
  const lines = stripped.split('\n');
  const out = [...lines];
  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);
  const body = downgraded > 0 ? flagSummaryHeader(out.join('\n'), downgraded) : out.join('\n');
  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };
}

// Re-export for backward compatibility
export { addSystemChecks } from './report-sanitize-system-checks.js';
