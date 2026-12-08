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
 * citation pass (report-block-downgrade.ts) now ALWAYS runs.
 */
import { verifyFinding } from './finding-verify.js';
import { checkInjectionClaim } from './injection-claim-check.js';
import { hasExplicitVerdict, hasVerdictMarker } from './report-verdict-marker.js';
import { blockEnd, blockStart, downgradeBlock, downgradeMissingCitations } from './report-block-downgrade.js';
import { downgradeUnknownKbIds } from './report-unknown-kb-ids.js';
import { addSystemChecks } from './report-sanitize-system-checks.js';

/** Why a block was downgraded. */
interface BlockVerdict {
  /** The first cited ref that does NOT verify (undefined = every ref is fine). */
  badRef?: string;
  /** How many citations the block carries (0 = it cites nothing at all). */
  checks: number;
  /** Why the cited line range does NOT contain the quoted evidence. */
  driftReason?: string;
}

/** Verify every citation of one block against the real workspace. */
function verifyBlock(block: string, root: string): BlockVerdict {
  const v = verifyFinding(block, root);
  const drift = v.checks.find((c) => c.kind === 'line' && !c.found);
  const bad = v.checks.find((c) => !c.found && c.kind !== 'line');
  return { badRef: bad?.ref, checks: v.checks.length, driftReason: drift?.reason };
}

/** Why the block must be downgraded (undefined = the block survives). */
function blockFailureReason(block: string, root: string): string | undefined {
  const verdict = verifyBlock(block, root);
  if (verdict.badRef) return verdict.badRef;
  const injection = checkInjectionClaim(block, root);
  if (injection.reason) return injection.reason;
  if (verdict.driftReason) return verdict.driftReason;
  if (verdict.checks === 0 && hasExplicitVerdict(block)) return 'no file:symbol citation';
  return undefined;
}

/** Re-verify every CONFIRMED block; downgrade the ones with a bad citation. */
function downgradeMarkerBlocks(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!hasVerdictMarker(lines[i]!)) continue;
    const end = blockEnd(lines, i);
    const reason = blockFailureReason(lines.slice(i, end).join('\n'), root);
    downgraded += downgradeBlock(out, i, end, reason);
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

/** Downgrade every verdict-marker block; returns how many markers changed. */
export function sanitizeReport(text: string, workspaceRoot: string, sessionId?: string): { text: string; downgraded: number } {
  if (!text) return { text, downgraded: 0 };
  const lines = text.split('\n');
  const out = [...lines];
  // SA4E-445 W4: always run both passes (even without a [CONFIRMED] marker).
  let downgraded = downgradeMarkerBlocks(lines, out, workspaceRoot);
  downgraded += downgradeMissingCitations(lines, out, workspaceRoot);
  // SA4E-445 Vòng 6.2 (HM3): a KB id that is in NO row of the session's
  // findings index is a fabricated pointer — label the line + downgrade its
  // block (the line itself is never deleted).
  downgraded += downgradeUnknownKbIds(lines, out, workspaceRoot, sessionId);
  // SA4E-445 P18 (JJ16): cross-reference scope descriptions with verified reads
  // addSystemChecks returns the text with SYSTEM-CHECK labels added in-band;
  // the original sentences are never removed.
  const checkedText = addSystemChecks(downgraded > 0 ? flagSummaryHeader(out.join('\n'), downgraded) : out.join('\n'), workspaceRoot, sessionId ?? undefined);
  const finalText = downgraded > 0 ? flagSummaryHeader(checkedText, downgraded) : checkedText;
  return { text: finalText, downgraded };
}

// Re-export for backward compatibility
export { addSystemChecks } from './report-sanitize-system-checks.js';