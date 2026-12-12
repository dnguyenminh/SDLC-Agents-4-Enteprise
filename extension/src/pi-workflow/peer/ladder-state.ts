/**
 * Group C (design-c §8.2 step 6, §8.4 atomicity): builds the LadderState and decides the next step in
 * ONE synchronous block. There is NO `await` between "read edges -> decide -> record wait edge / reserve
 * helper", so two ladders that target each other cannot both pass the deadlock check. Profiles are
 * loaded synchronously inside the same block (no async step may be added here).
 */
import type { LadderState, LadderStep } from './models/resolution.js';
import type { PlanContext } from './models/negotiator-deps.js';
import { decideNext } from './ladder-decision.js';
import { helperSlotFree, reserveHelper } from './negotiation-state.js';
import { matchTaskToProfile } from './responsibility-matcher.js';
import { profileKey } from './role-profiles.js';
import { needsExecution } from './task-normalizer.js';
import { addWait, receiverWaitingOnCaller } from './wait-graph.js';
import { atMaxDepth } from './tab-tools.js';

/** Result of one atomic planning block. */
export interface Plan {
  step: LadderStep;
  /** Set for `wait`: removes exactly this wait's edge (call in a finally). */
  removeEdge?: () => void;
  /** True when a helper slot was reserved (pair with `releaseHelper` in a finally). */
  reserved: boolean;
}

/** The caller's own verdict is never lenient, whatever its `spawnedByPeer` flag says. */
function callerView(pc: PlanContext): { verdict: LadderState['callerVerdict']; canExecute: boolean } {
  const { bus } = pc.deps;
  const id = bus.deps.registry.peekIdentity(pc.ctx.callerTabId);
  const profile = pc.deps.profiles(id?.workspaceRoot ?? '', id ? profileKey(id) : '');
  const verdict = matchTaskToProfile(pc.req.message, profile, { lenient: false }).verdict;
  return { verdict, canExecute: !id?.readOnly && !profile.cannotExecute };
}

/** Builds the LadderState (reads both wait-edge sources). Synchronous. */
export function buildLadderState(pc: PlanContext): LadderState {
  const { deps, ctx, req, rej, loop } = pc;
  const caller = callerView(pc);
  const taskNeedsExecution = needsExecution(req.message);
  const helperAllowed = !loop.helperFailed && !!deps.tabManager && !atMaxDepth(deps.bus, ctx.callerTabId) && helperSlotFree(ctx.callerTabId);
  return {
    code: rej.code, receiverIsAncestor: pc.receiverIsAncestor,
    receiverWaitingOnCaller: receiverWaitingOnCaller(deps.bus.deps.tasks, req.toTabId, ctx.callerTabId),
    receiverGone: loop.receiverGone, callerVerdict: caller.verdict, callerCanExecute: caller.canExecute,
    taskNeedsExecution, callerCanSelf: caller.canExecute || !taskNeedsExecution,
    receiverScopeVerdict: rej.scopeVerdict, busyForMs: rej.busyForMs ?? 0,
    retriesUsed: loop.retriesUsed, helperAllowed,
  };
}

/** The atomic block: build state -> decide -> record wait edge or reserve helper. NO await. */
export function planStep(pc: PlanContext): Plan {
  const step = decideNext(buildLadderState(pc));
  if (step.step === 'wait') return { step, reserved: false, removeEdge: addWait(pc.ctx.callerTabId, pc.req.toTabId) };
  if (step.step === 'spawn') { reserveHelper(pc.ctx.callerTabId); return { step, reserved: true }; }
  return { step, reserved: false };
}
