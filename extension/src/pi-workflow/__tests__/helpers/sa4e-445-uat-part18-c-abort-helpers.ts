/** SA4E-445 Part 18C - Abort test helpers. */

import { GuardState, createGuardState } from '../../session-host/repetitive-guard-state.js';

/** Helper: create callback that clears all pending calls. */
export function makeClearPendingCallback(state: GuardState): () => void {
  return () => {
    state.pendingCalls.forEach((_, id) => {
      state.pendingCalls!.delete(id);
    });
  };
}

/** Helper: create a guard context with pending calls configured. */
export function createAbortContext() {
  const state = createGuardState(1000);
  const clearPending = makeClearPendingCallback(state);
  const ctx: any = {
    state,
    enforceBudgets: true,
    usableBudget: 100,
    headroomRatio: 0.7,
    maxCalls: 25,
    trip: () => {},
    hooks: {
      onTurnAbort: clearPending,
      onToolEvent: () => {},
    },
  };
  state.pendingCalls.set('call-1', { toolName: 'tool1', args: {} });
  state.pendingCalls.set('call-2', { toolName: 'tool2', args: {} });
  return ctx;
}