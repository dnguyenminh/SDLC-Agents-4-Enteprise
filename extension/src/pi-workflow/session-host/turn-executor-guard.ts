/**
 * SA4E-445 BB2 — the GUARD OPTIONS of ONE turn.
 *
 * (Split out of turn-executor-run.ts — one concern per file, ≤20 lines/function.)
 *
 * The synthesis turn of a worker is REPORT-ONLY: the brake must never kill it
 * and the carried counter (already at 70% headroom) must not be summed into
 * it — LIVE EVIDENCE (session `75098fd8`): 8/16 workers died with
 * `stop=error err=This operation was aborted` on their report turn.
 */
import type { RepetitiveGuardOptions } from './turn-guards.js';
import { usableTokensOf } from '../../pi-agent/models/ContextBudget.js';
import { proportionalHeadroomRatio } from '../../pi-agent/proportional-budget.js';
import type { SessionTurnOptions } from './types.js';
import type { TurnState } from './turn-executor-state.js';
import { verifierBudgetLimits, WORKER_VERIFIER_MAX_TOOL_CALLS } from '../peer/worker-budget.js';

/**
 * SA4E-445 FIX — the context the PREVIOUS turn ended at.
 *
 * The worker loop carries the guard's absolute counter into the next turn
 * (`priorUsedTokens`). When it is absent the session's own history is the
 * base. The two are NEVER summed: the carried counter already contains the
 * history, so adding it twice made the 70% headroom trip on the SECOND turn
 * of every worker (the live worker died before its first finding).
 */
export function baseTokensOf(state: TurnState, opts: SessionTurnOptions | undefined): number {
  const carried = Math.max(0, opts?.priorUsedTokens ?? 0);
  return carried > 0 ? carried : state.historyTokens;
}

/**
 * SA4E-454 m3 review P1 (Bug #4): the hard tool-call cap of a VERIFIER turn.
 * At 128K the dynamic budget grants ~150 calls in Turn 1 — a verifier only
 * re-checks cited pairs, so it gets the 20-call ceiling (env-overridable).
 */
function verifierToolCap(): number {
  const cap = verifierBudgetLimits().maxTools;
  return cap > 0 ? cap : WORKER_VERIFIER_MAX_TOOL_CALLS;
}

/**
 * SA4E-454 dot 8.4 — the PROPORTIONAL token headroom of one turn: 15%
 * synthesis reserve [3K, 8K], ≤85% of usable. The flat 0.70 ratio cut 32K+
 * workers at ~62% of the window (dogfood 2026-12-16); the guard's own default
 * stays 0.70 (the direct unit tests pin it).
 */
function headroomOpts(state: TurnState): Pick<RepetitiveGuardOptions, 'usableTokens' | 'tokenHeadroomRatio'> {
  const usable = usableTokensOf(state.budget);
  return { usableTokens: usable, tokenHeadroomRatio: proportionalHeadroomRatio(usable) };
}

/** The options of the turn guard (the evidence ledger + the EBV mode). */
export function guardOptions(
  state: TurnState, opts: SessionTurnOptions | undefined, turnOriginTag: string, promptTokens: number,
): RepetitiveGuardOptions {
  // SA4E-445 BB2: a SYNTHESIS turn is report-only — brake never kills it.
  const synthesis = opts?.synthesisMode === true;
  const initialTokens = synthesis
    ? Math.max(0, promptTokens)
    : baseTokensOf(state, opts) + Math.max(0, promptTokens);
  // SA4E-445 W1 peer brakes; SA4E-454 m3 P1: verifier capped at 20 calls on
  // 128K too; synthesis turns stay uncapped (report-only).
  const peerBatch = turnOriginTag === 'peer' && !synthesis;
  const verifierCap = state.isVerifier === true && !synthesis ? { maxToolCalls: verifierToolCap() } : {};
  return {
    budget: state.budget,
    ...headroomOpts(state),
    initialTokens,
    sessionId: state.pumpCtx.evidenceSessionId,
    workspaceRoot: state.workspaceRoot,
    ebvMode: opts?.ebvMode === 'verify',
    recordEvidence: turnOriginTag === 'peer',
    enforceTurnBudgets: peerBatch,
    ...verifierCap,
  };
}
