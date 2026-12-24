/**
 * The STOP RULES a worker follows to decide BY ITSELF when to stop exploring
 * and report — instead of a hard-coded wall-clock cut.
 *
 * LIVE 2026-12-24 (worker `5a39e444`): the host cut the worker at 20 min
 * while it was still progressing; it was never told the rule nor how much
 * budget it had left, and its 22 minutes of evidence were lost.
 *
 * Two pieces:
 *   1. STOP_RULES — appended to EVERY worker task (auto AND manual spawns);
 *   2. budgetStatusLine — appended to every continuation prompt, so the worker
 *      sees its PROGRESS budget (files, context, tool calls) and can wrap up.
 * The host still enforces the file / context budgets (worker-work-loop-budget.ts)
 * as a safety net; the rules make the worker stop BEFORE it reaches them.
 */
import { usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { workerBudgetLimits } from './worker-budget.js';
import { filesCovered } from './worker-work-loop-budget.js';
import type { WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

/** Marker that tells the envelope the rules are already in the task. */
export const STOP_RULES_MARKER = 'STOP RULES';
/** Share of the file budget at which the worker must start its report. */
const WRAP_UP_FILE_SHARE = 0.8;
/** Share of the usable context at which the worker must start its report. */
const WRAP_UP_CONTEXT_SHARE = 0.7;

/** The rules block of a worker task. */
// Kept short: it rides on the pinned 8.400-char 16K leaf prompt budget.
export const STOP_RULES = [
  `${STOP_RULES_MARKER} — you decide when to stop exploring, then REPORT:`,
  '1. DONE: every task question has file:line evidence → stop.',
  `2. BUDGET: [BUDGET STATUS] shows files ≥${WRAP_UP_FILE_SHARE * 100}% or context ≥${WRAP_UP_CONTEXT_SHARE * 100}% → stop.`,
  '3. NO PROGRESS: 2 tool calls in a row gave no new evidence → stop.',
  '4. BLOCKED: OUT_OF_SCOPE / denied → report it as a gap, no workaround.',
  '5. Report what you verified AND what you did not cover.',
].join('\n');

/** The rules block unless the task already carries it. */
export function stopRulesFor(message: string): string[] {
  return message.includes(STOP_RULES_MARKER) ? [] : [STOP_RULES];
}

/** Percent (0–999) of `used` over `limit`, or undefined when unknown. */
function pct(used: number | undefined, limit: number | undefined): number | undefined {
  if (typeof used !== 'number' || typeof limit !== 'number' || !(limit > 0)) return undefined;
  return Math.round((used / limit) * 100);
}

/**
 * The progress-budget line of the next continuation prompt.
 * @param state the loop state (tool calls, used tokens)
 * @param sessionCtx the session (context window, ledger)
 */
export function budgetStatusLine(state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): string {
  const maxFiles = workerBudgetLimits(sessionCtx?.nCtx).maxFiles;
  const files = filesCovered(state.result, sessionCtx);
  const nCtx = sessionCtx?.nCtx;
  const ctxPct = pct(state.usedTokens ?? state.result.usedTokens, typeof nCtx === 'number' && nCtx > 0 ? usableFromNCtx(nCtx) : undefined);
  const filesPart = maxFiles > 0 ? `files read: ${files}/${maxFiles}` : `files read: ${files}`;
  const ctxPart = ctxPct === undefined ? '' : ` · context: ${ctxPct}% of usable`;
  const wrapUp = (maxFiles > 0 && files >= maxFiles * WRAP_UP_FILE_SHARE) || (ctxPct ?? 0) >= WRAP_UP_CONTEXT_SHARE * 100;
  const advice = wrapUp
    ? ' → STOP exploring now and write your report (STOP RULES #2).'
    : ' → continue only if a task question is still unanswered (STOP RULES #1).';
  return `[BUDGET STATUS] ${filesPart}${ctxPart} · tool calls: ${state.totalTools}${advice}`;
}

/** The continuation prompt followed by the budget status line. */
export function withBudgetStatus(prompt: string, state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): string {
  return `${prompt}\n\n${budgetStatusLine(state, sessionCtx)}`;
}
