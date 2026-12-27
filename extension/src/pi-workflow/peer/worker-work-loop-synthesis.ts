/**
 * SA4E-445 fix #9 (gap e) — the FINDING BUDGET (host-enforced).
 *
 * The report cap used to be a PROMPT instruction only ("up to 3 findings") —
 * a model could (and did) report forty. The cap is now enforced by the host:
 * when the report carries MORE findings than the budget allows, the host runs
 * EXACTLY ONE condensation turn that asks for the most important findings
 * plus every remaining verified finding on one `ADDITIONAL VERIFIED FINDINGS`
 * line. A report within the cap triggers NO extra model call.
 *
 * FAIL-SAFE (the hard rule of this feature): a valid finding is NEVER
 * dropped, truncated or downgraded. The condensed report is accepted ONLY
 * when it still carries EVERY finding anchor and EVERY verdict of the
 * original — otherwise the ORIGINAL report is kept untouched.
 *
 * The findings are counted with the EXISTING decomposer (finding-decomposer.ts
 * `decompose`) — no second parser is written here.
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { decompose } from './finding-decomposer.js';
import { hasStructuredFinding } from './worker-report-shape.js';
import { workerBudgetLimits } from './worker-budget.js';
import { WORKER_INTERNAL_LANGUAGE, buildWorkerReportProtocol } from './worker-report-protocol.js';
import { findingsSignal } from './worker-report-protocol.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type { WorkerFinalResult } from './worker-work-loop-types.js';

/** The verdict tags a condensation must never change or drop. */
const VERDICT_RE = /\[(CONFIRMED|REFUTED|CORRECTED)\]/g;

/** The ONE condensation turn (no more tools — the report is rewritten, not re-verified). */
export const WORKER_CONDENSE_FINDINGS_PROMPT =
  'You reported MORE findings than the report budget allows. Rewrite the report NOW: keep the MOST ' +
  'IMPORTANT findings as the main findings (same "file:line — symptom — root cause" shape) and list EVERY ' +
  'remaining VERIFIED finding on ONE line that starts with "ADDITIONAL VERIFIED FINDINGS:". Do NOT drop any ' +
  'finding and do NOT change any verdict: every [CONFIRMED] / [REFUTED] / [CORRECTED] tag and every file:line ' +
  'you cited must survive verbatim. Do NOT call any more tools. ' +
  WORKER_INTERNAL_LANGUAGE + buildWorkerReportProtocol('audit');

/** The findings a report carries (the existing decomposer is the ONE parser). */
export function countReportFindings(text: string): number {
  if (!hasStructuredFinding(text)) return 0;
  // The count follows the decomposer's semantics (one finding per table row /
  // bold finding block / heading section) and is bounded by MAX_FINDINGS.
  return decompose(text ?? '').length;
}

/** The verdict tags of a report (the ones that must survive a condensation). */
export function verdictTokens(text: string): string[] {
  return [...(text ?? '').matchAll(VERDICT_RE)].map((m) => `[${m[1]}]`).sort();
}

/** A normalized, comparable form of a finding claim. */
function claimKey(claim: string): string {
  return claim.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);
}

/** The identity anchor of every finding (its citation, else its claim). */
export function findingAnchors(text: string): string[] {
  return decompose(text ?? '').map((f) => f.citations[0] ?? claimKey(f.claim));
}

/** True when the report carries the machine-readable findings sentinel ("FINDINGS: <n>"). */
function hasFindingsSentinel(text: string): boolean {
  return findingsSignal(text) !== 'none';
}

/**
 * True when the condensed report keeps EVERY finding and EVERY verdict.
 *
 * The check is deliberately STRICT (the fail-safe): the verdict multiset must
 * be identical, every finding anchor must still be cited and the machine-
 * readable findings sentinel must survive. A condensation that drops (or
 * rewords away) a finding is rejected — the original report wins.
 */
export function preservesAllFindings(original: string, condensed: string): boolean {
  const before = verdictTokens(original);
  const after = verdictTokens(condensed);
  if (before.length !== after.length) return false;
  if (before.some((v, i) => v !== after[i])) return false;
  if (hasFindingsSentinel(original) && !hasFindingsSentinel(condensed)) return false;
  const haystack = condensed.toLowerCase();
  return findingAnchors(original).every((a) => haystack.includes(a.toLowerCase()));
}

/** The prompt of the ONE condensation turn. */
export function condensationPromptFor(text: string, count: number, cap: number): string {
  return [
    WORKER_CONDENSE_FINDINGS_PROMPT,
    `Your report lists ${count} findings — the budget allows ${cap}.`,
    `Your current report:\n${text.slice(0, 8000)}`,
  ].join('\n\n');
}

/** The visible note: the report was condensed to the finding budget. */
export function budgetCondensedNote(count: number, cap: number): string {
  return `WORKER BUDGET: reported ${count} findings (cap ${cap}); ${count - cap} additional findings kept under ADDITIONAL VERIFIED FINDINGS.`;
}

/** The visible note: the report exceeded the cap and was kept intact. */
export function budgetKeptNote(count: number, cap: number): string {
  return `WORKER BUDGET: reported ${count} findings (cap ${cap}); report kept intact — the condensation would have dropped evidence.`;
}

/** Condense the report when it exceeds the finding budget (ONE turn, fail-safe). */
export async function maybeCondenseFindings(
  host: PeerSessionTurnExecutor, result: WorkerFinalResult, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
): Promise<WorkerFinalResult> {
  const original = result.text ?? '';
  const cap = workerBudgetLimits().maxFindings;
  const count = countReportFindings(original);
  if (count <= cap) return result;
  try {
    const condensed = await host.promptTurn(condensationPromptFor(original, count, cap), opts, onToolEvent, onThinking);
    const text = (condensed.text ?? '').trim();
    if (text.length === 0) return result;
    if (!preservesAllFindings(original, text)) {
      return { ...result, text: `${original}\n\n${budgetKeptNote(count, cap)}` };
    }
    return { ...result, text: `${text}\n\n${budgetCondensedNote(count, cap)}` };
  } catch {
    // SA4E-445 V2: a condensation failure (PEER_007, context overflow, …) must
    // NEVER kill the worker — the original report is already complete.
    return result;
  }
}
