/**
 * SA4E-454 — the auto-delegation MODES of the Harness v2.
 *
 * The `16384` cliff used to switch the auto-delegation OFF above the small
 * tier (the 32K/64K/128K models lost the Doer → Checker round). The mode
 * setting replaces the cliff with a FILTERED, always-available delegation.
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

describe('SA4E-454 shouldAskStrategy — the backward compatibility', () => {
  it('a legacy call-site keeps the OLD behaviour below the cliff', () => {
    expect(shouldAskStrategy(LEGACY)).toBe(true);
  });

  it('a legacy call-site keeps the OLD behaviour ABOVE the cliff', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768 })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072 })).toBe(false);
  });

  it('a legacy call-site with an unknown window keeps the OLD behaviour', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: undefined })).toBe(false);
  });

  it('the physical guardrails are unchanged', () => {
    expect(shouldAskStrategy({ ...LEGACY, isRealSession: false })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, alreadyDelegated: true })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, taskLength: 3 })).toBe(false);
  });
});

describe('SA4E-454 shouldAskStrategy — the autoDelegate modes', () => {
  it('off ⇒ never ask (at EVERY nCtx)', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'off' })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'off', task: REVIEW_TASK })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'off', task: REVIEW_TASK })).toBe(false);
  });

  it('always ⇒ ask at EVERY nCtx (the cliff is bypassed)', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'always' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'always' })).toBe(true);
  });

  it('always ⇒ the physical guardrails STILL apply', () => {
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', isRealSession: false })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', alreadyDelegated: true })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, autoDelegateMode: 'always', taskLength: 3 })).toBe(false);
  });

  it('auto ⇒ the intent gate decides ABOVE the cliff', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'auto', task: REVIEW_TASK })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'auto', task: REVIEW_TASK })).toBe(true);
  });

  it('auto ⇒ a plain Q&A goes straight to Direct Mode above the cliff', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 32768, autoDelegateMode: 'auto', task: 'giải thích pattern Observer' })).toBe(false);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 131072, autoDelegateMode: 'auto', task: 'chào bạn' })).toBe(false);
  });

  it('auto ⇒ at/below the cliff the OLD behaviour is unchanged', () => {
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 16384, autoDelegateMode: 'auto', task: 'giải thích pattern Observer' })).toBe(true);
    expect(shouldAskStrategy({ ...LEGACY, nCtx: 8192, autoDelegateMode: 'auto', task: 'chào bạn' })).toBe(true);
  });
});

describe('SA4E-454 dogfood — nCtx undefined (provider window never probed)', () => {
  it('auto + a coordination/review task ⇒ ask (the intent gate decides, not the missing window)', () => {
    const opts = { ...LEGACY, nCtx: undefined, autoDelegateMode: 'auto' as const };
    expect(shouldAskStrategy({ ...opts, task: 'phối hợp team review workspace và tìm lỗi nhé' })).toBe(true);
    expect(shouldAskStrategy({ ...opts, task: REVIEW_TASK })).toBe(true);
  });

  it('auto + a plain Q&A / no task ⇒ still false (byte-exact legacy behaviour)', () => {
    const opts = { ...LEGACY, nCtx: undefined, autoDelegateMode: 'auto' as const };
    expect(shouldAskStrategy({ ...opts, task: 'chào bạn' })).toBe(false);
    expect(shouldAskStrategy({ ...opts })).toBe(false);
  });
});
