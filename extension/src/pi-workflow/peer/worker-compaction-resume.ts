/**
 * SA4E-454 dot 8.5 Muc 3 — the Compact → Shrink → CONTINUE decision of the
 * worker work loop (split out of worker-work-loop-run.ts).
 *
 * LIVE EVIDENCE (`dfbfb54d`): 9/11 workers hit `TOKEN_HEADROOM_REACHED` at
 * 35–58% context, the OLD path forced a synthesis turn and LOCKED every tool
 * ⇒ 0/8 Doers submitted a finding. Now a HIGH-window headroom stop calls the
 * REAL `session.compact()`; on a REAL shrink (< 65% usable) the loop CONTINUES
 * from the `Next Move` section with the tools OPEN.
 */
import { usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { COMPACT_RESUME_PROMPT, compactResumeEligible } from './worker-work-loop-policy.js';
import { reportContext } from './worker-work-loop-state.js';
import type { PeerSessionTurnExecutor } from './types-session.js';
import type { WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

/** The shape of the host's `compact()` result (the narrowed contract). */
interface HostCompactResult { tokensAfter?: number; summary?: string }

/**
 * TRUE (and mutate `state` for the next turn) when the loop may continue after
 * a REAL compact: eligibility checked, `session.compact()` succeeded and the
 * context dropped below 65% of usable. Any failure → `false` (the loop falls
 * back to the synthesis turn).
 */
export async function compactAndResume(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext,
): Promise<boolean> {
  if (!compactResumeEligible(state, sessionCtx, host)) return false;
  const nCtx = sessionCtx!.nCtx!;
  let res: HostCompactResult | undefined;
  try { res = await host.compact?.(); } catch { return false; }
  const after = res?.tokensAfter;
  if (typeof after !== 'number' || after <= 0) return false;
  if (after >= Math.floor(usableFromNCtx(nCtx) * 0.65)) return false;
  state.compactionCycles = (state.compactionCycles ?? 0) + 1;
  state.usedTokens = after;
  state.result.usedTokens = after;
  state.continuePrompt = COMPACT_RESUME_PROMPT;
  reportContext(state, sessionCtx);
  return true;
}

/** The resume prompt of a successful cycle (re-exported for the loop). */
export { COMPACT_RESUME_PROMPT };