/**
 * SA4E-454 M2 (bit H2) — the ADVERSARIAL Direct-Mode Checker.
 *
 * The H2 hole: a Direct-Mode answer with a bug/fix claim had NO independent
 * verification (the UAT `d0090a5e` defect: a wrong `definitions.push`
 * explanation of the REAL `ModuleRegistry.ts:135` reached the user).
 *
 * THE RULE (RFC §2): when the answer carries claims, spawn ONE headless
 * fresh-context Checker with READ-ONLY tools. The checker sees the CLAIMS
 * only — NEVER the Doer's monologue/reasoning or its conclusion framing —
 * and returns a verdict per claim. The verdicts are applied DETERMINISTICALLY:
 *   CONFIRMED  → the claim is kept untouched;
 *   REFUTED    → the claim's block is downgraded through the EXISTING
 *                `report-block-downgrade.ts` mechanism + the in-band marker
 *                `[UNVERIFIED — CHECKER REFUTED: …]`;
 *   CORRECTED  → the checker's correction is attached in-band;
 *   error / timeout / no runner → FAIL-OPEN: the claim stays + the marker
 *                `[SYSTEM-CHECK: independent checker unavailable]`.
 */
import { logger } from '../../logger.js';
import { extractBugFixClaims, type DirectClaim } from './direct-claim-extractor.js';
import { resolveDirectCheckerRunner, isTurnAutoDelegated } from './direct-checker-runtime.js';
import { getVerificationMode } from '../../config/harness-settings.js';
import { downgradeAncestors, downgradeBlock } from './report-block-downgrade.js';

/** The in-band marker of a REFUTED claim (spec §2 wording). */
export const checkerRefutedMark = (reason: string): string => `[UNVERIFIED — CHECKER REFUTED: ${reason}]`;
/** The fail-open marker (checker error / timeout / unavailable). */
export const CHECKER_UNAVAILABLE_MARK = '[SYSTEM-CHECK: independent checker unavailable]';
/** The in-band marker of a CORRECTED claim. */
export const checkerCorrectionMark = (fix: string): string => `[CHECKER CORRECTION: ${fix}]`;

/** The checker budget (a hung helper must never hang the visible-text path). */
const CHECKER_TIMEOUT_MS = 120_000;
/** The verdict line contract of the checker reply (`C1 VERDICT: REFUTED — …`). */
const VERDICT_LINE_RE = /^\s*C?(\d+)[.)]?\s*(?:VERDICT|verdict)\s*[:=]\s*(CONFIRMED|REFUTED|CORRECTED)\s*(?:[-—:]\s*(.+))?/;

/** The verdict of ONE claim. */
export interface ClaimVerdict {
  verdict: 'CONFIRMED' | 'REFUTED' | 'CORRECTED';
  note: string;
}

/** The checker task: the claims + the read-only verification contract. */
export function buildCheckerTask(claims: readonly DirectClaim[], workspaceRoot: string): string {
  const list = claims.map((c, i) => `C${i + 1}: ${c.text}`).join('\n');
  return (
    `You are an independent adversarial CHECKER. Workspace: ${workspaceRoot}\n` +
    `Another agent made the claims below. Do NOT trust them. Verify EACH claim against the REAL source on disk.\n` +
    `TOOLS: read_code_block, grep, ls ONLY (read-only). Do NOT edit anything.\n` +
    `For EVERY claim output exactly ONE line:\n` +
    `C<number> VERDICT: CONFIRMED | REFUTED | CORRECTED — <one-line reason / correction>\n\n` +
    `CLAIMS:\n${list}\n`
  );
}

/** Parse the checker reply into per-claim verdicts (unparsed claims are absent). */
export function parseCheckerVerdicts(output: string, claimCount: number): Map<number, ClaimVerdict> {
  const out = new Map<number, ClaimVerdict>();
  if (!output) return out;
  for (const m of output.matchAll(new RegExp(VERDICT_LINE_RE.source, 'gm'))) {
    const index = Number(m[1]) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= claimCount || out.has(index)) continue;
    out.set(index, { verdict: m[2] as ClaimVerdict['verdict'], note: (m[3] ?? '').trim().slice(0, 200) });
  }
  return out;
}

/** Race the runner against the checker budget (a hung helper never blocks a turn). */
async function runWithTimeout(runner: NonNullable<ReturnType<typeof resolveDirectCheckerRunner>>, task: string, tabId: string | undefined): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), CHECKER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([runner(task, tabId ?? ''), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Append a marker to ONE line (in-band, the sentence is never removed). */
function markLine(out: string[], lineIndex: number, mark: string): void {
  out[lineIndex] = `${out[lineIndex]} ${mark}`;
}

/** Fail-open: every claim gets the unavailable marker. */
function markAllUnavailable(text: string, claims: readonly DirectClaim[], why: string): string {
  const out = text.split('\n');
  for (const c of claims) markLine(out, c.line, CHECKER_UNAVAILABLE_MARK);
  logger.info('direct checker unavailable', { why, claims: claims.length });
  return out.join('\n');
}

/**
 * The gate + the application of the Direct-Mode Checker (the ONE wiring point
 * is `turn-visible-prompt.ts`, BEFORE `sanitizeVisibleReport`). Every skipped
 * gate returns the input BYTE-IDENTICAL.
 */
export async function applyDirectCheckerVerdicts(
  text: string,
  opts: { workspaceRoot?: string; tabId?: string; turnOrigin?: string },
): Promise<string> {
  if (!text?.trim() || opts.turnOrigin === 'peer' || !opts.workspaceRoot) return text;
  if (getVerificationMode() === 'fast') return text;
  if (isTurnAutoDelegated(opts.tabId)) return text;
  const claims = extractBugFixClaims(text);
  if (claims.length === 0) return text;
  const runner = resolveDirectCheckerRunner();
  if (!runner) return markAllUnavailable(text, claims, 'no runner');
  try {
    const output = await runWithTimeout(runner, buildCheckerTask(claims, opts.workspaceRoot), opts.tabId);
    if (!output) return markAllUnavailable(text, claims, 'timeout/empty');
    return applyVerdicts(text, claims, parseCheckerVerdicts(output, claims.length));
  } catch (err) {
    logger.warn('direct checker failed', { err: String(err) });
    return markAllUnavailable(text, claims, 'error');
  }
}

/** Apply the parsed verdicts to the answer (CONFIRMED keeps the line). */
function applyVerdicts(text: string, claims: readonly DirectClaim[], verdicts: ReadonlyMap<number, ClaimVerdict>): string {
  const out = text.split('\n');
  let changed = false;
  for (let i = 0; i < claims.length; i++) {
    const claim = claims[i]!;
    const v = verdicts.get(i);
    if (!v || v.verdict === 'CONFIRMED') continue;
    changed = true;
    if (v.verdict === 'REFUTED') downgradeRefuted(out, claim, v.note);
    else markLine(out, claim.line, checkerCorrectionMark(v.note || 'checker proposed a correction'));
  }
  return changed ? out.join('\n') : text;
}

/**
 * REFUTED: downgrade through the EXISTING downgrade mechanism — the verdict
 * markers of the CLAIM LINE are rewritten (`downgradeBlock` on the 1-line
 * scope: a Direct-Mode answer's lines are INDEPENDENT claims, unlike a
 * report's finding blocks) and the verdict-carrying ANCESTOR headings above
 * it follow (`downgradeAncestors`).
 */
function downgradeRefuted(out: string[], claim: DirectClaim, note: string): void {
  const reason = `CHECKER REFUTED: ${note || 'the independent checker contradicted the claim'}`;
  downgradeBlock(out, claim.line, claim.line + 1, reason);
  downgradeAncestors(out, out, claim.line, reason);
  markLine(out, claim.line, checkerRefutedMark(note || 'contradicted by the independent checker'));
}
