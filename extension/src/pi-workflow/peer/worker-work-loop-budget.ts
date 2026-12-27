/**
 * SA4E-445 fix #9 (gaps d/e) — the HOST-ENFORCED worker budgets.
 *
 * Until fix #9 the three budgets (20 min / 25 files / 3 findings) lived ONLY
 * in the prompt (delegation-budget.ts `workerBudgetLines`) — a model may
 * ignore a prompt instruction, so the ceilings were advisory. They are now
 * enforced by the HOST on the evidence the HOST owns:
 *
 *   - TIME   — the wall-clock the worker turn has been running;
 *   - FILES  — the distinct files the worker really touched (its tool calls
 *              + its evidence ledger — never a self-reported number);
 *   - FINDINGS — the findings of the report (worker-work-loop-synthesis.ts).
 *
 * The budgets are READ, never written: no evidence is deleted, truncated or
 * downgraded here — the worker is only told to STOP and to report.
 */
import { filesFromLedger } from './agent-run-files.js';
import { verifierBudgetLimits, workerBudgetLimits } from './worker-budget.js';
import { budgetDurationLabel } from './worker-budget-format.js';
import type {
  WorkerBudgetStop,
  WorkerLoopSessionContext,
  WorkerTurnResult,
} from './worker-work-loop-types.js';

/** The distinct file paths a set of tool calls touched. */
export function filesFromToolCalls(calls: ReadonlyArray<unknown> | undefined): string[] {
  const files = new Set<string>();
  for (const raw of calls ?? []) {
    const t = raw as { arguments?: Record<string, unknown> };
    const args = t.arguments ?? {};
    const path = args.file_path ?? args.path;
    if (typeof path === 'string' && path.length > 0) files.add(path);
  }
  return [...files];
}

/** The distinct files the worker really covered (its tool calls + its ledger). */
export function filesCovered(result: WorkerTurnResult, sessionCtx?: WorkerLoopSessionContext): number {
  const fromCalls = filesFromToolCalls(result.toolCalls);
  const fromLedger = sessionCtx?.sessionId && sessionCtx.workspaceRoot
    ? filesFromLedger(sessionCtx.sessionId, sessionCtx.workspaceRoot)
    : [];
  return new Set([...fromCalls, ...fromLedger]).size;
}

/**
 * SA4E-454 m3 Bug #4 — the effective TIME limit: a verifier's cap (240_000 ms)
 * wins over the worker cap (20 min) when it is the tighter one. A disabled
 * worker cap (0) does NOT disable the verifier cap.
 */
function timeLimitOf(limits: { timeMs: number }, isVerifier: boolean): number {
  if (!isVerifier) return limits.timeMs;
  const verifierMs = verifierBudgetLimits().timeMs;
  return limits.timeMs > 0 ? Math.min(limits.timeMs, verifierMs) : verifierMs;
}

/**
 * The budget that stopped the loop (undefined while the worker is within budget).
 *
 * SA4E-454 m3 Bug #4: a VERIFIER additionally stops at 20 tool calls — its
 * loop then ends and the synthesis turn churns the verdict (findings not yet
 * re-verified stay UNVERIFIED). The Doer budgets are UNCHANGED (100%).
 */
export function budgetStop(
  startedAt: number,
  result: WorkerTurnResult,
  sessionCtx?: WorkerLoopSessionContext,
): WorkerBudgetStop | undefined {
  const limits = workerBudgetLimits(sessionCtx?.nCtx);
  const isVerifier = sessionCtx?.isVerifier === true;
  const elapsed = Date.now() - startedAt;
  const timeMs = timeLimitOf(limits, isVerifier);
  if (timeMs > 0 && elapsed >= timeMs) {
    return { kind: 'time', limit: timeMs, used: elapsed };
  }
  if (isVerifier) {
    const maxTools = verifierBudgetLimits().maxTools;
    const tools = result.toolCalls?.length ?? 0;
    if (maxTools > 0 && tools >= maxTools) {
      return { kind: 'tools', limit: maxTools, used: tools };
    }
  }
  const files = filesCovered(result, sessionCtx);
  if (limits.maxFiles > 0 && files >= limits.maxFiles) {
    return { kind: 'files', limit: limits.maxFiles, used: files };
  }
  return undefined;
}

/** The visible note: the host stopped the worker on a budget. */
export function budgetStopNote(stop: WorkerBudgetStop): string {
  if (stop.kind === 'tools') {
    return `WORKER BUDGET STOP: the verifier hit its ${stop.limit}-tool-call budget — findings not yet re-verified stay UNVERIFIED in the verdict.`;
  }
  if (stop.kind === 'time') {
    return `WORKER BUDGET STOP: the worker hit its ${budgetDurationLabel(stop.limit)} work budget — the report covers what it verified.`;
  }
  return `WORKER BUDGET STOP: the worker hit its ${stop.limit}-file budget — the report covers what it verified.`;
}
