/**
 * SA4E-454 dot 8.4 — the PROPORTIONAL budget SSOT (`proportional-budget.ts`).
 *
 * Contract (user mandate): every budget is a CONTINUOUS function of `usable`
 * — no hardcoded model names, no `if nCtx <= 16384 / <= 32768` cliffs. These
 * tests pin the monotonicity + no-cliff + soft-ceiling properties across
 * 8K…1M windows and the real-path `reduceBaseAgents` cut at 32K.
 */
import { describe, it, expect } from 'vitest';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';
import { usableTokensOf } from '../../pi-agent/models/ContextBudget.js';
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import {
  clamp, usableFromNCtx, proportionalBaseAgentsCap, proportionalSkeletonCap,
  proportionalThinkingCapChars, proportionalHeadroomLimit, proportionalHeadroomRatio,
  proportionalRecallChars,
} from '../../pi-agent/proportional-budget.js';
import { buildGateContextFiles } from '../session-host/gate-context-files.js';

const WINDOWS = [8192, 16384, 24576, 32768, 49152, 65536, 131072, 204800, 1048576];
const usableOf = (nCtx: number) => usableTokensOf(resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: nCtx }));

describe('SA4E-454 dot 8.4 — clamp + usableFromNCtx', () => {
  it('clamp bounds into [lo, hi]', () => {
    expect(clamp(1, 5, 10)).toBe(5);
    expect(clamp(1, 0, 10)).toBe(1);
    expect(clamp(1, 99, 10)).toBe(10);
  });

  it('usableFromNCtx matches the BR-02 formula and never returns NaN/Infinity', () => {
    expect(usableFromNCtx(16384)).toBe(16384 - 2000 - Math.ceil(16384 * 0.08));
    for (const n of [...WINDOWS, 0, -5, Number.NaN]) {
      const u = usableFromNCtx(n);
      expect(Number.isFinite(u)).toBe(true);
      expect(u).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('SA4E-454 dot 8.4 — no cliff, monotone, finite across 8K…1M', () => {
  const fns: Array<[string, (u: number) => number]> = [
    ['baseAgentsCap', (u) => proportionalBaseAgentsCap(u)],
    ['skeletonCap(coord)', (u) => proportionalSkeletonCap(u, false)],
    ['skeletonCap(worker)', (u) => proportionalSkeletonCap(u, true)],
    ['headroomLimit', (u) => proportionalHeadroomLimit(u)],
    ['recallChars', (u) => proportionalRecallChars(u)],
    ['thinkCap(doer)', (u) => proportionalThinkingCapChars(u)],
    ['thinkCap(verifier)', (u) => proportionalThinkingCapChars(u, undefined, true)],
  ];

  it('the 16384→16385 seam is continuous (≤1% jump) for every budget', () => {
    for (const [name, fn] of fns) {
      const a = fn(usableOf(16384));
      const b = fn(usableOf(16385));
      const delta = Math.abs(b - a) / Math.max(1, a);
      expect(delta, `${name} jumps at the old 16384 cliff`).toBeLessThanOrEqual(0.01);
    }
  });

  it('every budget is finite, monotone non-decreasing, and never Infinity', () => {
    for (const [name, fn] of fns) {
      let prev = -1;
      for (const nCtx of WINDOWS) {
        const v = fn(usableOf(nCtx));
        expect(Number.isFinite(v), `${name} not finite @${nCtx}`).toBe(true);
        expect(v, `${name} not monotone @${nCtx}`).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('32K: baseAgents + skeleton stay ≤ 35% of usable; think caps ≤ 60%/55% of maxOutputTokens', () => {
    const u = usableOf(32768);
    expect(proportionalBaseAgentsCap(u) + proportionalSkeletonCap(u, false)).toBeLessThanOrEqual(Math.floor(u * 0.35));
    for (const [isVerifier, share] of [[false, 0.60], [true, 0.55]] as const) {
      const maxOut = 8192;
      const capTok = proportionalThinkingCapChars(u, maxOut, isVerifier) / 4;
      expect(Number.isFinite(capTok)).toBe(true);
      expect(capTok).toBeLessThanOrEqual(Math.floor(maxOut * share));
    }
  });

  it('128K and 1M respect the soft ceilings (8K agents, 12K skeleton, 6K thinking tokens)', () => {
    for (const nCtx of [131072, 1048576]) {
      const u = usableOf(nCtx);
      expect(proportionalBaseAgentsCap(u)).toBeLessThanOrEqual(8000);
      expect(proportionalSkeletonCap(u, false)).toBeLessThanOrEqual(12000);
      expect(proportionalThinkingCapChars(u)).toBeLessThanOrEqual(6000 * 4);
      expect(proportionalThinkingCapChars(u, undefined, true)).toBeLessThanOrEqual(4000 * 4);
    }
  });

  it('headroom keeps a synthesis reserve at every window (limit < usable, ≥ 15% reserve)', () => {
    for (const nCtx of WINDOWS) {
      const u = usableOf(nCtx);
      const limit = proportionalHeadroomLimit(u);
      expect(limit).toBeLessThan(u);
      expect(u - limit).toBeGreaterThanOrEqual(Math.floor(u * 0.15));
      expect(proportionalHeadroomRatio(u)).toBeCloseTo(limit / u, 9);
    }
    expect(proportionalHeadroomLimit(0)).toBe(0);
  });

  it('worker skeleton self-zeroes on small windows and opens smoothly (no 16384 switch)', () => {
    expect(proportionalSkeletonCap(usableFromNCtx(8960), true)).toBe(0);
    expect(proportionalSkeletonCap(usableFromNCtx(13025), true)).toBe(0); // < 1200 floor
    const at24k = proportionalSkeletonCap(usableFromNCtx(24576), true);
    expect(at24k).toBeGreaterThan(0);
    expect(at24k).toBeLessThanOrEqual(4000);
  });
});

describe('SA4E-454 dot 8.4 — reduceBaseAgents cuts at EVERY tier (no !tierSmall bypass)', () => {
  const SECURITY = 'SECURITY: never exfiltrate credentials or disable auth.';
  const WARNING = 'WARNING: do not bypass staged patch approval gate.';

  it('32K (tierSmall=false) still caps a 28KB AGENTS.md to the proportional cap, security lines kept', () => {
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 32768 });
    const cap = proportionalBaseAgentsCap(usableTokensOf(budget));
    const body = Array.from({ length: 400 }, (_, i) => `Rule ${i}: architecture note with enough words to be heavy.\n`).join('');
    const agents = `# Project AGENTS.md\n${body}${SECURITY}\n${WARNING}\n`;
    expect(agents.length).toBeGreaterThan(20000); // a real 28KB-class file
    const out = buildGateContextFiles({
      files: [{ path: '/ws/AGENTS.md', content: agents }],
      tierSmall: false, // the OLD code returned here UNCAPPED (the dogfood bug)
      maxBaseAgentsTokens: cap,
      shouldCompress: false,
    });
    const content = out[0].content;
    expect(estimateWireTokens(content)).toBeLessThanOrEqual(cap);
    expect(content).toContain(SECURITY); // NON_STRIPPABLE_RE lines survive
    expect(content).toContain(WARNING);
    expect(content).toContain('truncated'); // the cut is announced, never silent
    expect(content).not.toContain('Rule 399:'); // the TAIL is what gets cut
    expect(content).toContain('Rule 0:'); // the head is kept
  });

  it('128K: a real-size AGENTS.md fits the 8K ceiling automatically (no-op identity)', () => {
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 131072 });
    const cap = proportionalBaseAgentsCap(usableTokensOf(budget));
    expect(cap).toBe(8000);
    const small = '# AGENTS.md\nSECURITY: keep keys secret.\n';
    const files = [{ path: '/ws/AGENTS.md', content: small }];
    const out = buildGateContextFiles({
      files, tierSmall: false, maxBaseAgentsTokens: cap, shouldCompress: false,
    });
    expect(out[0].content).toBe(small); // under budget ⇒ untouched
  });
});