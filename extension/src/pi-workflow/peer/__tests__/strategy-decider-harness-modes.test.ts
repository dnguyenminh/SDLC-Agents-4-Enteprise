/**
 * SA4E-454 — the auto-delegation MODES of the Harness v2.
 *
 * The `16384` cliff used to switch the auto-delegation OFF above the small
 * tier; the mode setting replaced the cliff. SA4E-454 goes one step further:
 * the regex/text intent gate (`needsDelegationCheck`) is REMOVED, so the LLM
 * `decideStrategy` is consulted at EVERY nCtx and for plain Q&A too — the
 * only user opt-out is the mode `off`. The physical guardrails are unchanged.
 */
import { describe, it, expect } from 'vitest';
import { shouldAskStrategy } from '../strategy-decider.js';

/** The OLD call-site shape (no mode, no task) — the backward-compat contract. */
const LEGACY = {
  isRealSession: true,
  nCtx: 16384,
  smallTierThreshold: 16384,
  alreadyDelegated: false,
  taskLength: 20,
};

/** A task that carries a coordination / review / multi-scope intent. */
const REVIEW_TASK = 'review toàn bộ backend';

describe('SA4E-454 shouldAskStrategy — the cliff AND the regex gate are gone', () => {
  it('a legacy call-site asks at EVERY nCtx (16K / 32K / 128K / undefined)', () => {
    expect(shouldAskStrategy(LEGACY)).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768 })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072 })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: undefined })).toBe(true);
  });

  it('even a plain Q&A above the old cliff reaches the LLM (no regex gate)', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'auto', task: 'giải thích pattern Observer' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'auto', task: 'chào bạn' })).toBe(true);
  });

  it('the physical guardrails are unchanged', () => {
    expect(shouldAskStrategy({ ...LEGACY, isRealSession: false })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, alreadyDelegated: true })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, taskLength: 3 })).toBe(false);
  });
});

describe('SA4E-454 shouldAskStrategy — the autoDelegate modes', () => {
  it('off ⇒ never ask (at EVERY nCtx) — the only user opt-out', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'off' })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'off', task: REVIEW_TASK })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'off', task: REVIEW_TASK })).toBe(false);
  });

  it('always ⇒ ask at EVERY nCtx', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'always' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'always' })).toBe(true);
  });

  it('always ⇒ the physical guardrails STILL apply', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', isRealSession: false })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', alreadyDelegated: true })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', taskLength: 3 })).toBe(false);
  });

  it('auto ⇒ a review task asks at EVERY nCtx (the LLM decides, not a regex)', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'auto', task: REVIEW_TASK })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'auto', task: REVIEW_TASK })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: undefined, autoDelegateMode: 'auto', task: REVIEW_TASK })).toBe(true);
  });
});