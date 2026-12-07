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
import type { SessionTurnOptions } from './types.js';
import type { TurnState } from './turn-executor-state.js';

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

/** The options of the turn guard (the evidence ledger + the EBV mode). */
export function guardOptions(
  state: TurnState, opts: SessionTurnOptions | undefined, turnOriginTag: string, promptTokens: number,
): RepetitiveGuardOptions {
  // SA4E-445 BB2: a SYNTHESIS turn is report-only — the brake must never kill
  // it and the carried counter (already at 70% headroom) must not be summed.
  const synthesis = opts?.synthesisMode === true;
  const initialTokens = synthesis
    ? Math.max(0, promptTokens)
    : baseTokensOf(state, opts) + Math.max(0, promptTokens);
  return {
    budget: state.budget,
    usableTokens: usableTokensOf(state.budget),
    // SA4E-445 FIX: the guard's counter is the budget of the WHOLE worker run:
    // the counter the previous turn ended at + the prompt of THIS turn.
    initialTokens,
    sessionId: state.pumpCtx.evidenceSessionId,
    workspaceRoot: state.workspaceRoot,
    ebvMode: opts?.ebvMode === 'verify',
    // SA4E-445 reviewer fix #1: a WORKER turn records what it really read.
    recordEvidence: turnOriginTag === 'peer',
    // SA4E-445 W1: a worker turn enforces the batch budget (25 calls / 70%).
    enforceTurnBudgets: turnOriginTag === 'peer' && !synthesis,
  };
}
