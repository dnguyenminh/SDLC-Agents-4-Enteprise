/**
 * SA4E-450 — the CONFIRMED-SCOPE pass of the report sanitizer.
 *
 * WHAT IT DOES (the live r15 report — 4 fabricated coordinator findings):
 *   1. it finds every verdict-marker HEADING (`### ✅ [CONFIRMED] …`) and
 *      verifies EVERY block of its scope (F-01..F-04), not only the first;
 *   2. a failing block gets an IN-BAND note on its citation line
 *      (`[SYSTEM-CHECK UNVERIFIED — <reason>]`) — the finding is never deleted;
 *   3. every verdict marker of the block is downgraded;
 *   4. the verdict-carrying ANCESTORS are downgraded too (the shared
 *      `[CONFIRMED]` heading can no longer stay CONFIRMED because ONE of its
 *      findings is fabricated).
 *
 * THE FAIL-SAFE: the note is attached to the citation of the FAILING ref —
 * a real finding that shares the heading is never labelled (AC-450-6).
 *
 * SA4E-450 (TA F1): the heading keeps its OWN claim — a heading that carries
 * a citation is verified against the evidence of its scope (report-heading-claim.ts)
 * and is labelled + downgraded on its own line when that claim does not hold.
 */
import { ALREADY_NOTED_RE, DENIAL_RE, downgradeAncestors, downgradeBlock } from './report-block-downgrade.js';
import { blockFailure, type BlockFailure } from './report-block-verdict.js';
import { confirmedScopes, type ConfirmedScope, type ScopeBlock } from './report-confirmed-scope.js';
import { headingClaimFailure } from './report-heading-claim.js';
import { fencedAnchorsAt, type AnchorAt } from './source-matcher-anchors.js';

/** A line that carries a `file:line` citation. */
const CITE_LINE_RE = /[\w.@/-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh):\d/;

/** The in-band note of a failing block (the exact bracket the gate reads). */
export function inBandNote(reason: string): string {
  return `[SYSTEM-CHECK UNVERIFIED — ${reason}]`;
}

/** The line the note belongs to (the citation of the failing ref). */
function labelTarget(
  lines: readonly string[], out: readonly string[], block: ScopeBlock, ref?: string,
): number {
  const rel = ref ? ref.slice(0, ref.lastIndexOf(':')) : '';
  // A line that the missing-file pass already emptied or replaced is NOT a
  // label target — the note would land on a removed line.
  const usable = (i: number) => out[i]!.trim().length > 0 && !out[i]!.includes('[SYSTEM-CHECK REMOVED');
  for (let i = block.start; i < block.end; i++) {
    if (rel && lines[i]!.includes(rel) && usable(i)) return i;
  }
  for (let i = block.start; i < block.end; i++) {
    if (CITE_LINE_RE.test(lines[i]!) && usable(i)) return i;
  }
  for (let i = block.start; i < block.end; i++) {
    if (lines[i]!.trim() && usable(i)) return i;
  }
  return -1;
}

/** Attach the in-band note to one line (idempotent, never on a denial). */
function applyNote(lines: readonly string[], out: string[], index: number, reason: string): number {
  if (index < 0) return 0;
  if (!out[index]!.trim()) return 0;
  if (ALREADY_NOTED_RE.test(out[index]!)) return 0;
  if (DENIAL_RE.test(lines[index]!)) return 0;
  out[index] = `${out[index]} ${inBandNote(reason)}`;
  return 1;
}

/**
 * The text of ONE block of a scope.
 *
 * SA4E-450 S3: the SCOPE HEADING is not the claim of its first block — the
 * claim is what the block states. The heading is verified through the blocks
 * it covers (and downgraded through the ancestor rule) ⇒ PURE PROSE under a
 * confirmed heading is never failed with "no file:symbol citation".
 *
 * SA4E-450 (TA F1): the heading keeps its OWN claim — it is verified by
 * `headingClaimFailure` (the heading's own citation), never by the body.
 */
function blockText(lines: readonly string[], scope: ConfirmedScope, block: ScopeBlock): string {
  if (block.start !== scope.heading) return lines.slice(block.start, block.end).join('\n');
  // SA4E-454 dot 8.7.3 Muc 2: the heading IS the block's first line. Skip it ONLY
  // when it is a PURE GROUP heading (no `file:line` — SA4E-450 S3: pure prose under
  // a confirmed heading is never failed). A FINDING heading that CARRIES a citation
  // (`### F-01 [CONFIRMED] — e2e/src/cast.ts:19-24`) must STAY visible so
  // `verifyFinding` sees the cited file + symbol + line bounds — skipping it made
  // `cited = []`, scanned the whole SCAN_BUDGET and false-downgraded 10/12 real
  // findings on the 128K run (live `22907abf`).
  const from = CITE_LINE_RE.test(lines[scope.heading]!) ? block.start : block.start + 1;
  return lines.slice(from, block.end).join('\n');
}

/** The evidence anchors of a scope (the fenced code of its blocks). */
function scopeAnchors(lines: readonly string[], scope: ConfirmedScope): AnchorAt[] {
  const out: AnchorAt[] = [];
  for (const block of scope.blocks) {
    out.push(...fencedAnchorsAt(lines.slice(block.start, block.end).join('\n')));
  }
  return out;
}

/** Label + downgrade the HEADING of a scope whose own claim does not hold. */
function failHeading(lines: readonly string[], out: string[], scope: ConfirmedScope, failure: BlockFailure): number {
  const target = scope.heading;
  let changed = applyNote(lines, out, target, failure.reason);
  changed += downgradeBlock(out, target, target + 1, failure.reason);
  changed += downgradeAncestors(lines, out, target, failure.reason);
  return changed;
}

/** Label + downgrade ONE failing block of a confirmed scope. */
function failBlock(lines: readonly string[], out: string[], block: ScopeBlock, failure: BlockFailure): number {
  const target = labelTarget(lines, out, block, failure.ref);
  let changed = applyNote(lines, out, target, failure.reason);
  changed += downgradeBlock(out, block.start, block.end, failure.reason);
  changed += downgradeAncestors(lines, out, block.start, failure.reason);
  return changed;
}

/** Verify every block of every CONFIRMED scope; downgrade the failing ones. */
export function downgradeConfirmedScopes(lines: readonly string[], out: string[], root: string): number {
  let downgraded = 0;
  for (const scope of confirmedScopes(lines)) {
    // SA4E-450 (TA F1): the heading's OWN citation is a claim of its own.
    const headingFailure = headingClaimFailure(lines[scope.heading]!, scopeAnchors(lines, scope), root);
    if (headingFailure) downgraded += failHeading(lines, out, scope, headingFailure);
    for (const block of scope.blocks) {
      const text = blockText(lines, scope, block);
      const failure = blockFailure(text, root);
      if (!failure) continue;
      downgraded += failBlock(lines, out, block, failure);
    }
  }
  return downgraded;
}
