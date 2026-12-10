/**
 * SA4E-450 — the VERDICT of one report block (why it must be downgraded).
 *
 * The verdict is computed from the REAL workspace — never from the model:
 *   1. the citation exists (file / symbol / bounds)      → `report-block-verdict`;
 *   2. the cited line range holds the quoted evidence     → finding-line-content;
 *   3. an injection claim is backed by a query site       → injection-claim-check;
 *   4. the block states a verdict but cites NOTHING       → nothing to confirm.
 *
 * Rule 4 applies ONLY when the block ITSELF states a CLAIM (a verdict of its
 * own, a quoted code block or a finding title) — a PURE PROSE sub-block of a
 * confirmed scope that cites nothing is not a claim (the fail-safe rule: a
 * legitimate finding is NEVER downgraded, and prose is never a fabrication).
 */
import { verifyFinding } from './finding-verify.js';
import { checkInjectionClaim } from './injection-claim-check.js';
import { hasExplicitVerdict } from './report-verdict-marker.js';
import { fencedAnchorsAt } from './source-matcher-anchors.js';

/** Why a block was downgraded. */
export interface BlockFailure {
  /** The reason (the message of the downgrade). */
  reason: string;
  /** The cited ref that failed (undefined = the block cites nothing). */
  ref?: string;
}

/** The verdict of one block against the real workspace. */
interface BlockVerdict {
  /** The first cited ref that does NOT verify (undefined = every ref is fine). */
  badRef?: string;
  /** How many citations the block carries (0 = it cites nothing at all). */
  checks: number;
  /** The cited range whose quoted evidence is missing. */
  driftRef?: string;
  /** Why the cited line range does NOT contain the quoted evidence. */
  driftReason?: string;
}

/** Verify every citation of one block against the real workspace. */
function verifyBlock(block: string, root: string): BlockVerdict {
  const v = verifyFinding(block, root);
  const drift = v.checks.find((c) => c.kind === 'line' && !c.found);
  const bad = v.checks.find((c) => !c.found && c.kind !== 'line');
  return {
    badRef: bad?.ref, checks: v.checks.length,
    driftRef: drift?.ref, driftReason: drift?.reason,
  };
}

/**
 * SA4E-450 (the live r15 report) — the SCOPE heading is not the claim of its
 * first block: the claim is what the block STATES (a verdict of its own, a
 * quoted code block or a finding title). PURE PROSE under a confirmed heading
 * ("Đã kiểm tra toàn bộ phạm vi") states nothing that a citation could back
 * ⇒ it must never be failed with "no file:symbol citation".
 *
 * SA4E-450 (TA F1): the caller passes the BODY of the block (the scope heading
 * is excluded) ⇒ the claim is counted on the BODY only. The heading keeps its
 * own claim, verified by `report-heading-claim.ts`.
 */
const FINDING_TITLE_RE = /^\s*\*\*\s*(?:#\d|F-\d|T-\d|Bug\s*#?\d|Finding\s*#?\d)/i;

/** The block states a claim that a citation must back (never pure prose). */
function hasClaim(block: string): boolean {
  if (hasExplicitVerdict(block)) return true;
  if (fencedAnchorsAt(block).length > 0) return true;
  return block.split('\n').some((l) => FINDING_TITLE_RE.test(l));
}

/** Why the block must be downgraded (undefined = the block survives). */
export function blockFailure(block: string, root: string): BlockFailure | undefined {
  const verdict = verifyBlock(block, root);
  if (verdict.badRef) return { reason: verdict.badRef, ref: verdict.badRef };
  const injection = checkInjectionClaim(block, root);
  if (injection.reason) return { reason: injection.reason };
  if (verdict.driftReason) return { reason: verdict.driftReason, ref: verdict.driftRef };
  if (verdict.checks === 0 && hasClaim(block)) return { reason: 'no file:symbol citation' };
  return undefined;
}
