/**
 * SA4E-454 — the CONTINUOUS window-scaling policy (RFC §3.2 — table 3.2).
 *
 * The `16384` cliff used to flip a dozen production switches at once. The
 * policy replaces it with a CONTINUOUS scale and the ≤16384 tier keeps its
 * EXACT old values (zero regression on the 16K tier).
 */
import { describe, it, expect } from 'vitest';
import {
  chatEvictionCapForWindow,
  scopeSplitThresholdForWindow,
  thinkingCapCharsForWindow,
  toolLoadoutProfileForWindow,
  workerMaxFilesForWindow,
} from '../window-scaling-policy.js';

/** A history budget BELOW the 16K cap (the worker budget of the old tests). */
const HIST_SMALL = 9500;

/** A history budget ABOVE every tier cap (the eviction cap must bind). */
const HIST_LARGE = 30_000;

/** The 16K chat cap (the old `WORKER_16K_CHAT_BUDGET_CAP`). */
const CAP_16K = 8500;

describe('SA4E-454 window-scaling-policy — table 3.2 (the four markers)', () => {
  it('nCtx = 16384 ⇒ 16K tier: 10 / 30 / 4000 / min(h,8500) / compact-5', () => {
    expect(workerMaxFilesForWindow(16384)).toBe(10);
    expect(scopeSplitThresholdForWindow(16384)).toBe(30);
    expect(thinkingCapCharsForWindow(16384)).toBe(4000);
    expect(chatEvictionCapForWindow(16384, HIST_LARGE)).toBe(CAP_16K);
    expect(toolLoadoutProfileForWindow(16384)).toBe('compact-5');
  });

  it('nCtx = 32768 ⇒ 32K tier: 17 / 35 / 8000 / min(h,floor(n*0.52)) / lean-12', () => {
    expect(workerMaxFilesForWindow(32768)).toBe(17);
    expect(scopeSplitThresholdForWindow(32768)).toBe(35);
    expect(thinkingCapCharsForWindow(32768)).toBe(8000);
    expect(chatEvictionCapForWindow(32768, HIST_LARGE)).toBe(Math.floor(32768 * 0.52));
    expect(toolLoadoutProfileForWindow(32768)).toBe('lean-12');
  });

  it('nCtx = 65536 ⇒ 64K tier: 31 / 60 / 14000 / h / lean-12 (default leanMediumMode)', () => {
    expect(workerMaxFilesForWindow(65536)).toBe(31);
    expect(scopeSplitThresholdForWindow(65536)).toBe(60);
    expect(thinkingCapCharsForWindow(65536)).toBe(14000);
    expect(chatEvictionCapForWindow(65536, HIST_LARGE)).toBe(HIST_LARGE);
    expect(toolLoadoutProfileForWindow(65536)).toBe('lean-12');
  });

  it('nCtx = 131072 ⇒ top tier: 40 / 80 / no cap / h / full', () => {
    expect(workerMaxFilesForWindow(131072)).toBe(40);
    expect(scopeSplitThresholdForWindow(131072)).toBe(80);
    expect(thinkingCapCharsForWindow(131072)).toBeUndefined();
    expect(chatEvictionCapForWindow(131072, HIST_LARGE)).toBe(HIST_LARGE);
    expect(toolLoadoutProfileForWindow(131072)).toBe('full');
  });
});

describe('SA4E-454 window-scaling-policy — the tier boundaries', () => {
  it('16385 ⇒ the 32K tier (the cliff is gone: ONE token wider, another tier)', () => {
    expect(workerMaxFilesForWindow(16385)).toBe(17);
    expect(scopeSplitThresholdForWindow(16385)).toBe(35);
    expect(thinkingCapCharsForWindow(16385)).toBe(8000);
    expect(toolLoadoutProfileForWindow(16385)).toBe('lean-12');
  });

  it('32769 ⇒ the 64K tier (default leanMediumMode=true)', () => {
    expect(workerMaxFilesForWindow(32769)).toBe(31);
    expect(scopeSplitThresholdForWindow(32769)).toBe(60);
    expect(thinkingCapCharsForWindow(32769)).toBe(14000);
    expect(toolLoadoutProfileForWindow(32769)).toBe('lean-12');
  });

  it('65537 ⇒ the top tier (the thinking budget is NOT capped)', () => {
    expect(workerMaxFilesForWindow(65537)).toBe(40);
    expect(scopeSplitThresholdForWindow(65537)).toBe(80);
    expect(thinkingCapCharsForWindow(65537)).toBeUndefined();
    expect(toolLoadoutProfileForWindow(65537)).toBe('full');
  });
});

describe('SA4E-454 window-scaling-policy — the regression (≤16384 is byte-exact)', () => {
  it('nCtx = 16384 ⇒ the EXACT old values of every parameter', () => {
    expect(workerMaxFilesForWindow(16384)).toBe(10);
    expect(scopeSplitThresholdForWindow(16384)).toBe(30);
    expect(thinkingCapCharsForWindow(16384)).toBe(4000);
    expect(chatEvictionCapForWindow(16384, HIST_SMALL)).toBe(Math.min(HIST_SMALL, CAP_16K));
    expect(toolLoadoutProfileForWindow(16384)).toBe('compact-5');
  });

  it('nCtx = 8192 ⇒ the EXACT old values of every parameter', () => {
    expect(workerMaxFilesForWindow(8192)).toBe(10);
    expect(scopeSplitThresholdForWindow(8192)).toBe(30);
    expect(thinkingCapCharsForWindow(8192)).toBe(4000);
    expect(chatEvictionCapForWindow(8192, HIST_SMALL)).toBe(Math.min(HIST_SMALL, CAP_16K));
    expect(toolLoadoutProfileForWindow(8192)).toBe('compact-5');
  });

  it('an unknown / invalid window ⇒ the safe 16K tier', () => {
    expect(workerMaxFilesForWindow(undefined)).toBe(10);
    expect(scopeSplitThresholdForWindow(undefined)).toBe(30);
    expect(thinkingCapCharsForWindow(undefined)).toBe(4000);
    expect(chatEvictionCapForWindow(undefined, HIST_SMALL)).toBe(Math.min(HIST_SMALL, CAP_16K));
    expect(toolLoadoutProfileForWindow(undefined)).toBe('compact-5');
  });

  it('a NaN / non-positive window ⇒ the safe 16K tier', () => {
    expect(workerMaxFilesForWindow(Number.NaN)).toBe(10);
    expect(scopeSplitThresholdForWindow(0)).toBe(30);
    expect(thinkingCapCharsForWindow(-1)).toBe(4000);
    expect(chatEvictionCapForWindow(Number.NaN, HIST_SMALL)).toBe(Math.min(HIST_SMALL, CAP_16K));
    expect(toolLoadoutProfileForWindow(-1)).toBe('compact-5');
  });
});

describe('SA4E-454 window-scaling-policy — the user override', () => {
  it('a positive override wins at EVERY tier', () => {
    expect(thinkingCapCharsForWindow(16384, 1234)).toBe(1234);
    expect(thinkingCapCharsForWindow(32768, 1234)).toBe(1234);
    expect(thinkingCapCharsForWindow(65536, 1234)).toBe(1234);
    expect(thinkingCapCharsForWindow(131072, 1234)).toBe(1234);
  });

  it('an override of 0 (or undefined) ⇒ the tier value', () => {
    expect(thinkingCapCharsForWindow(32768, 0)).toBe(8000);
    expect(thinkingCapCharsForWindow(32768, undefined)).toBe(8000);
    expect(thinkingCapCharsForWindow(131072, 0)).toBeUndefined();
  });
});

describe('SA4E-454 Đợt 1 — leanMediumMode=false returns standard at BOTH 32K and 64K', () => {
  it('nCtx = 32768 with leanMediumMode=false ⇒ standard (not lean-12)', () => {
    expect(toolLoadoutProfileForWindow(32768, false)).toBe('standard');
  });

  it('nCtx = 65536 with leanMediumMode=false ⇒ standard (not lean-12)', () => {
    expect(toolLoadoutProfileForWindow(65536, false)).toBe('standard');
  });

  it('leanMediumMode=true / undefined keeps lean-12 at both medium tiers', () => {
    expect(toolLoadoutProfileForWindow(32768, true)).toBe('lean-12');
    expect(toolLoadoutProfileForWindow(65536, true)).toBe('lean-12');
    expect(toolLoadoutProfileForWindow(32768)).toBe('lean-12');
    expect(toolLoadoutProfileForWindow(65536, undefined)).toBe('lean-12');
  });

  it('the 16K and top tiers are unaffected by leanMediumMode', () => {
    expect(toolLoadoutProfileForWindow(16384, false)).toBe('compact-5');
    expect(toolLoadoutProfileForWindow(131072, false)).toBe('full');
  });
});
