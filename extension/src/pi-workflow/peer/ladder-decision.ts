/**
 * Group C (design-c §8.3): pure ladder decision, first matching row wins.
 * Order follows the user's: (a) do it yourself, (b) bounded wait for the right owner, (c) one helper,
 * (d) report as unverified. A caller never gets work its own role forbids (callerVerdict != out_of_scope).
 */
import { NEGOTIATION_BUSY_LONG_MS, NEGOTIATION_RETRY_DELAYS_MS } from './negotiation-constants.js';
import type { LadderState, LadderStep } from './models/resolution.js';

const MAX_RETRIES = NEGOTIATION_RETRY_DELAYS_MS.length;

/** The caller may do the work within its own role. */
function selfAllowed(s: LadderState): boolean {
  return s.callerCanSelf && s.callerVerdict !== 'out_of_scope';
}

/** Row 1: self at once, except an `unknown` caller facing a transiently busy `in_scope` owner. */
function rowSelfFirst(s: LadderState): boolean {
  if (!selfAllowed(s)) return false;
  return s.callerVerdict === 'in_scope' || s.code === 'PEER_011' || s.receiverScopeVerdict !== 'in_scope';
}

/** Row 2: waiting can still help. Never for PEER_011, an ancestor, a receiver waiting on us, or a gone/long-busy one. */
function waitPossible(s: LadderState): boolean {
  return s.code === 'PEER_012' && !s.receiverIsAncestor && !s.receiverWaitingOnCaller && !s.receiverGone
    && s.receiverScopeVerdict !== 'out_of_scope' && s.busyForMs < NEGOTIATION_BUSY_LONG_MS && s.retriesUsed < MAX_RETRIES;
}

/** Why nothing was possible (closed vocabulary). */
function unresolvedReason(s: LadderState): string {
  return s.callerVerdict === 'out_of_scope'
    ? 'no peer or helper available and the task is outside this role'
    : 'no helper possible and the caller cannot do it itself';
}

/** Returns the next ladder step. Nominal wait delay; the executor applies jitter. */
export function decideNext(s: LadderState): LadderStep {
  if (rowSelfFirst(s)) return { step: 'self' };
  if (waitPossible(s)) return { step: 'wait', delayMs: NEGOTIATION_RETRY_DELAYS_MS[s.retriesUsed] };
  if (selfAllowed(s)) return { step: 'self' };
  if (s.helperAllowed) return { step: 'spawn' };
  return { step: 'unresolved', why: unresolvedReason(s) };
}
