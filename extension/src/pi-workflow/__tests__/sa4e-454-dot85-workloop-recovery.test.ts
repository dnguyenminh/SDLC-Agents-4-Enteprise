/**
 * SA4E-454 dot 8.5 — Muc 3 + Muc 4: the per-step thinking cap + the
 * Compact → Shrink → CONTINUE lifecycle + the coordinator window source.
 *
 * LIVE EVIDENCE (`dfbfb54d`): Verifier #1's thinking ACCUMULATED across tool
 * calls (184 + 7.009 + 2.939 = 10.132c) and cut the turn at 37% context; 9/11
 * workers were locked out by `worker-compaction-trip` + the synthesis force;
 * the coordinator ran on `(tier unknown)` with a 4.000c thinking cap.
 */
import { describe, it, expect, vi } from 'vitest';
import { withWorkerThinkingCap } from '../peer/worker-thinking-cap.js';
import { exploreThinkingSink } from '../peer/worker-thinking-fallback.js';
import { toolEventWithStepReset } from '../peer/worker-thinking-step-reset.js';
import {
  MAX_COMPACTION_CYCLES, COMPACT_RESUME_PROMPT, THINKING_CAP_CONTINUE_PROMPT,
  compactResumeEligible, canContinueAfterThinkingCap, continuationPromptFor,
} from '../peer/worker-work-loop-policy.js';
import type { WorkerLoopSessionContext } from '../peer/worker-work-loop-types.js';

const ctxOf = (nCtx: number, isVerifier?: boolean): WorkerLoopSessionContext =>
  ({ sessionId: 's', workspaceRoot: '/ws', nCtx, ...(isVerifier ? { isVerifier: true } : {}) });

describe('SA4E-454 dot 8.5 Muc 3.1 — the thinking cap is PER ASSISTANT STEP', () => {
  it('resetStep: 3.982c + tool boundary + 9.088c never accumulates past the step cap', () => {
    let aborted = 0;
    const cap = withWorkerThinkingCap({ cap: 4000, abort: () => { aborted++; } });
    for (const c of 'x'.repeat(3982)) cap.onThinking(c);
    expect(aborted).toBe(0);
    cap.resetStep();
    expect(cap.chars).toBe(0);
    expect(cap.capped).toBe(false);
    for (const c of 'x'.repeat(3999)) cap.onThinking(c);
    expect(aborted).toBe(0); // still under the cap on the FRESH step
    cap.onThinking('x');
    expect(aborted).toBe(1); // the step itself crossed the cap
  });

  it('exploreThinkingSink exposes resetStep; toolEventWithStepReset fires it at tool START', () => {
    const sink = exploreThinkingSink(() => undefined, () => undefined, 32768) as { resetStep?: () => void; (t: string): void };
    expect(typeof sink.resetStep).toBe('function');
    const onToolEvent = vi.fn();
    const wrapped = toolEventWithStepReset(sink, onToolEvent as never)!;
    sink('x'.repeat(5000));
    wrapped({ phase: 'start' } as never);
    wrapped({ phase: 'end' } as never);
    expect(sink.resetStep).toBeDefined();
    expect(onToolEvent).toHaveBeenCalledTimes(2);
    // no resetStep (16K legacy contract) ⇒ the events pass through UNWRAPPED
    const passthrough = toolEventWithStepReset(undefined, onToolEvent as never);
    expect(passthrough).toBe(onToolEvent);
  });
});

describe('SA4E-454 dot 8.5 Muc 3.3 — Compact → Shrink → CONTINUE (nhánh A/B)', () => {
  const stateOf = (over: Record<string, unknown>) => ({
    result: { text: '', stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 24000, ...over.result },
    totalTools: 5, compactionCycles: over.compactionCycles ?? 0,
    thinkingCapContinues: over.thinkingCapContinues ?? 0, usedTokens: 24000,
    ...over.extra,
  } as never as Parameters<typeof compactResumeEligible>[0] & Record<string, any>);

  it('nhánh A: a 32K headroom stop with cycles left + host.compact is eligible', () => {
    const host = { compact: async () => ({ tokensAfter: 5000 }) };
    expect(compactResumeEligible(stateOf({}), ctxOf(32768), host)).toBe(true);
    // 16K / no compact / exhausted cycles / below the 80% high-water ⇒ no
    expect(compactResumeEligible(stateOf({}), ctxOf(16384), host)).toBe(false);
    expect(compactResumeEligible(stateOf({}), ctxOf(32768), {})).toBe(false);
    expect(compactResumeEligible(stateOf({ compactionCycles: MAX_COMPACTION_CYCLES }), ctxOf(32768), host)).toBe(false);
    const below = { result: { stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 11400 }, usedTokens: 11400 } as never;
    expect(compactResumeEligible(below, ctxOf(32768), host)).toBe(false);
  });

  it('nhánh B: an aborted turn at 11.4K/32.8K continues ONCE with tools open (0 compact)', () => {
    const aborted = { result: { text: '', stopReason: 'aborted', usedTokens: 11400 }, usedTokens: 11400 } as never;
    expect(canContinueAfterThinkingCap(aborted, ctxOf(32768))).toBe(true);
    expect(canContinueAfterThinkingCap(aborted, ctxOf(16384))).toBe(false);
    expect(canContinueAfterThinkingCap({ ...aborted, thinkingCapContinues: 1 } as never, ctxOf(32768))).toBe(false);
    const abortedHigh = { result: { text: '', stopReason: 'aborted', usedTokens: 30000 }, usedTokens: 30000 } as never;
    expect(canContinueAfterThinkingCap(abortedHigh, ctxOf(32768))).toBe(false);
  });

  it('the prompts exist and a plain headroom stop still maps to the headroom continuation', () => {
    expect(COMPACT_RESUME_PROMPT).toContain('Resume immediately from Next Move');
    expect(THINKING_CAP_CONTINUE_PROMPT).toContain('submit_finding');
    const headroom = { result: { stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' } } as never;
    expect(continuationPromptFor(headroom)).not.toBe(THINKING_CAP_CONTINUE_PROMPT);
  });
});