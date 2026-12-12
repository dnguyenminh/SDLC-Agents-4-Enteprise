/**
 * Group C — ladder decision table and invariants (design-c §8.3).
 */
import { describe, expect, it } from 'vitest';
import { decideNext } from '../ladder-decision.js';
import type { LadderState } from '../models/resolution.js';

const base: LadderState = {
  code: 'PEER_012', receiverIsAncestor: false, receiverWaitingOnCaller: false, receiverGone: false,
  callerVerdict: 'unknown', callerCanExecute: false, taskNeedsExecution: true, callerCanSelf: false,
  receiverScopeVerdict: 'unknown', busyForMs: 1000, retriesUsed: 0, helperAllowed: true,
};
const st = (o: Partial<LadderState>): LadderState => ({ ...base, ...o });

describe('decideNext rows', () => {
  it('(i) caller can self, unknown verdict, PEER_012, unknown-scope receiver -> self at once', () => {
    expect(decideNext(st({ callerCanSelf: true, taskNeedsExecution: false }))).toEqual({ step: 'self' });
  });

  it('(i-b) unknown caller facing a busy in_scope owner waits 2/4/8 s then does it itself, never spawns', () => {
    const s = st({ callerCanSelf: true, receiverScopeVerdict: 'in_scope' });
    expect(decideNext(s)).toEqual({ step: 'wait', delayMs: 2000 });
    expect(decideNext({ ...s, retriesUsed: 1 })).toEqual({ step: 'wait', delayMs: 4000 });
    expect(decideNext({ ...s, retriesUsed: 2 })).toEqual({ step: 'wait', delayMs: 8000 });
    expect(decideNext({ ...s, retriesUsed: 3 })).toEqual({ step: 'self' });
    expect(decideNext({ ...s, receiverIsAncestor: true })).toEqual({ step: 'self' });
    expect(decideNext({ ...s, receiverGone: true })).toEqual({ step: 'self' });
  });

  it('(ii) in_scope caller and every PEER_011 go to self', () => {
    expect(decideNext(st({ callerCanSelf: true, callerVerdict: 'in_scope', receiverScopeVerdict: 'in_scope' }))).toEqual({ step: 'self' });
    expect(decideNext(st({ callerCanSelf: true, code: 'PEER_011', receiverScopeVerdict: 'out_of_scope' }))).toEqual({ step: 'self' });
  });

  it('(iii) out-of-scope caller is never told to do it: wait, spawn, then unresolved', () => {
    const s = st({ callerCanSelf: true, callerVerdict: 'out_of_scope' });
    expect(decideNext(s)).toEqual({ step: 'wait', delayMs: 2000 });
    expect(decideNext({ ...s, receiverIsAncestor: true })).toEqual({ step: 'spawn' });
    expect(decideNext({ ...s, receiverIsAncestor: true, helperAllowed: false })).toMatchObject({ step: 'unresolved', why: expect.stringContaining('outside this role') });
  });

  it('(iv)(v)(vi) caller that cannot self: ancestor spawns; wait escalates to spawn; receiverGone spawns', () => {
    expect(decideNext(st({ receiverIsAncestor: true }))).toEqual({ step: 'spawn' });
    expect(decideNext(st({}))).toEqual({ step: 'wait', delayMs: 2000 });
    expect(decideNext(st({ retriesUsed: 3 }))).toEqual({ step: 'spawn' });
    expect(decideNext(st({ receiverGone: true }))).toEqual({ step: 'spawn' });
  });

  it('(vii) no helper -> unresolved', () => {
    expect(decideNext(st({ receiverIsAncestor: true, helperAllowed: false }))).toMatchObject({ step: 'unresolved' });
  });

  it('never waits for PEER_011, a receiver waiting on the caller, an out_of_scope receiver, or a long-busy one', () => {
    expect(decideNext(st({ code: 'PEER_011' })).step).toBe('spawn');
    expect(decideNext(st({ receiverWaitingOnCaller: true })).step).toBe('spawn');
    expect(decideNext(st({ receiverScopeVerdict: 'out_of_scope' })).step).toBe('spawn');
    expect(decideNext(st({ busyForMs: 60_000 })).step).toBe('spawn');
  });
});

describe('decideNext invariants (exhaustive over the state space)', () => {
  const bools = [false, true];
  const verdicts = ['in_scope', 'out_of_scope', 'unknown'] as const;
  const states: LadderState[] = [];
  for (const code of ['PEER_011', 'PEER_012'] as const)
    for (const anc of bools) for (const wait of bools) for (const gone of bools) for (const cv of verdicts)
      for (const rv of verdicts) for (const self of bools) for (const helper of bools)
        for (const retries of [0, 3]) states.push(st({ code, receiverIsAncestor: anc, receiverWaitingOnCaller: wait, receiverGone: gone, callerVerdict: cv, receiverScopeVerdict: rv, callerCanSelf: self, helperAllowed: helper, retriesUsed: retries, busyForMs: 0 }));

  it('unresolved implies no helper and (cannot self or out of scope)', () => {
    for (const s of states) if (decideNext(s).step === 'unresolved') {
      expect(!s.helperAllowed && (!s.callerCanSelf || s.callerVerdict === 'out_of_scope')).toBe(true);
    }
  });

  it('self implies the caller verdict is not out_of_scope and the caller can self', () => {
    for (const s of states) if (decideNext(s).step === 'self') {
      expect(s.callerVerdict).not.toBe('out_of_scope');
      expect(s.callerCanSelf).toBe(true);
    }
  });

  it('spawn implies cannot-self or out-of-scope caller; wait implies the documented preconditions', () => {
    for (const s of states) {
      const step = decideNext(s).step;
      if (step === 'spawn') expect(!s.callerCanSelf || s.callerVerdict === 'out_of_scope').toBe(true);
      if (step === 'wait') {
        expect(s.code).toBe('PEER_012');
        expect(!s.receiverIsAncestor && !s.receiverWaitingOnCaller && !s.receiverGone).toBe(true);
        expect(!s.callerCanSelf || s.callerVerdict === 'out_of_scope' || (s.callerVerdict === 'unknown' && s.receiverScopeVerdict === 'in_scope')).toBe(true);
      }
    }
  });
});
