/**
 * SA4E-454 m3 review P1 — Bug #4: trần 20 tool calls của Verifier bị lọt ở
 * Turn 1 trên 128K (dynamic budget cấp ~150). `isVerifier` từ host options
 * phải tới guardOptions → maxToolCalls = WORKER_VERIFIER_MAX_TOOL_CALLS (20),
 * nhưng synthesis turn (report-only) KHÔNG bị cap. Doer giữ dynamic budget.
 */
import { describe, it, expect } from 'vitest';
import { guardOptions } from '../turn-executor-guard.js';
import { WORKER_VERIFIER_MAX_TOOL_CALLS } from '../../peer/worker-budget.js';
import type { TurnState } from '../turn-executor-state.js';

/** A 128K verifier/doer turn state (the fields guardOptions reads). */
function stateOf(isVerifier?: boolean): TurnState {
  return {
    session: {},
    tier: 'large',
    budget: { nCtx: 128000, reserveOutput: 8000, safetyMargin: 2000 },
    getFile: () => undefined,
    pumpCtx: { session: {}, evidenceSessionId: 'tab-1' },
    historyTokens: 0,
    ...(isVerifier ? { isVerifier: true } : {}),
  } as unknown as TurnState;
}

describe('SA4E-454 m3 review P1 — guardOptions caps a VERIFIER at 20 tool calls on 128K', () => {
  it('isVerifier=true ở nCtx 128000 → maxToolCalls = 20 (Turn 1 included)', () => {
    const o = guardOptions(stateOf(true), undefined, 'peer', 100);
    expect(o.maxToolCalls).toBe(WORKER_VERIFIER_MAX_TOOL_CALLS);
    expect(o.maxToolCalls).toBe(20);
    expect(o.enforceTurnBudgets).toBe(true); // batch brakes unchanged
  });

  it('Doer (isVerifier false/undefined) giữ dynamic budget — không bị cap 20', () => {
    expect(guardOptions(stateOf(false), undefined, 'peer', 100).maxToolCalls).toBeUndefined();
    expect(guardOptions(stateOf(undefined), undefined, 'peer', 100).maxToolCalls).toBeUndefined();
  });

  it('synthesis turn của verifier KHÔNG bị cap (report-only)', () => {
    const o = guardOptions(stateOf(true), { synthesisMode: true }, 'peer', 100);
    expect(o.maxToolCalls).toBeUndefined();
    expect(o.enforceTurnBudgets).toBe(false);
  });
});
