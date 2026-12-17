/**
 * SA4E-454 dot 8.5.2 Muc 1 — the REAL `runWorkerWorkLoop` recovery integration.
 *
 * THE DOT 8.5 BUG: `armDot85Recovery` armed `state.continuePrompt` but
 * `continuationBlocked` still ran `!shouldContinueWork(...)` — which returns
 * `false` for BOTH `TOKEN_HEADROOM_REACHED` (via `isHeadroomStop`) AND
 * `aborted` ⇒ the loop broke BEFORE the resume prompt ever ran.
 *
 * Case A: headroom @ 32K → host.compact() shrinks 24K→5K → promptTurn IS
 *         called with COMPACT_RESUME_PROMPT + the context-compaction block
 *         carries `Compaction · 24K in` + the worker returns the RESUMED turn.
 * Case B: aborted @ 11.4K (37% of 32K) → host.compact() NEVER called →
 *         promptTurn called with THINKING_CAP_CONTINUE_PROMPT; a SECOND abort
 *         (thinkingCapContinues === 1) ends the loop into synthesis.
 */
import { describe, it, expect, vi } from 'vitest';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { COMPACT_RESUME_PROMPT, THINKING_CAP_CONTINUE_PROMPT } from '../peer/worker-work-loop-policy.js';
import type { WorkerLoopSessionContext } from '../peer/worker-work-loop-types.js';

const ctxOf = (nCtx: number): WorkerLoopSessionContext =>
  ({ sessionId: 's', workspaceRoot: '/ws', nCtx });

/** A scripted host: promptTurn returns the queued results in order. */
function scriptedHost(results: Array<Record<string, unknown>>, compact?: () => Promise<unknown>) {
  const promptTurn = vi.fn();
  for (const r of results) promptTurn.mockResolvedValueOnce(r as never);
  return {
    promptTurn,
    compact: compact ? vi.fn(compact) : undefined,
    abort: vi.fn(async () => undefined),
    compactLlm: undefined,
  } as never;
}

const toolEvent = (e: { name?: string; phase?: string; result?: string }) => e;

describe('SA4E-454 dot 8.5.2 Muc 1 — Nhánh A: headroom → compact → resume (REAL loop)', () => {
  it('headroom @ 32K compacts 24K→5K, promptTurn runs COMPACT_RESUME_PROMPT, block emitted, resumed result returned', async () => {
    const compact = vi.fn(async () => ({ tokensBefore: 24000, tokensAfter: 5000, summary: '## Next Move\n- read b.ts' }));
    // `first` is passed INTO the loop — the promptTurn queue starts with the RESUMED result.
    const host = scriptedHost([
      { text: 'resumed: F-02 read b.ts:10 — FINDINGS: 1', toolCalls: [{ name: 'read_code_block' }, { name: 'read_code_block' }, { name: 'submit_finding' }], stopReason: 'stop', usedTokens: 5400 },
    ], compact);
    const events: Array<{ name?: string; phase?: string; result?: string }> = [];
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [], stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 24000 },
      { turnOrigin: 'peer' }, (e) => events.push(toolEvent(e as never)), undefined, ctxOf(32768),
    );
    // compact ran EXACTLY once; the resume prompt RAN (the dot 8.5 bug broke here).
    expect(compact).toHaveBeenCalledTimes(1);
    expect(host.promptTurn).toHaveBeenCalledTimes(1);
    expect(host.promptTurn.mock.calls[0][0]).toBe(COMPACT_RESUME_PROMPT);
    // dot 8.7: the block is a start+end PAIR (the webview router needs both).
    const compactionEvents = events.filter((e) => e.name === 'context-compaction');
    expect(compactionEvents.map((e) => e.phase)).toEqual(['start', 'end']);
    const block = compactionEvents.find((e) => e.result !== undefined);
    expect(block?.result).toContain('Compaction · 24K in');
    expect(block?.result).toContain('## Next Move');
    // NO synthesis before the resumed turn: the worker returned the RESUMED result.
    expect(res.text).toContain('resumed: F-02');
  });

  it('a FAILED compact (tokensAfter >= 65% usable) falls back to synthesis (no resume prompt)', async () => {
    const compact = vi.fn(async () => ({ tokensBefore: 24000, tokensAfter: 22000, summary: '## Next Move\n- (nothing)' }));
    const host = scriptedHost([
      { text: 'FINAL: synthesized report — FINDINGS: 0', toolCalls: [], stopReason: 'stop', usedTokens: 22000 },
    ], compact);
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [], stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 24000 },
      { turnOrigin: 'peer' }, undefined, undefined, ctxOf(32768),
    );
    expect(compact).toHaveBeenCalledTimes(1);
    const prompts = host.promptTurn.mock.calls.map((c) => String(c[0]));
    expect(prompts.some((p) => p === COMPACT_RESUME_PROMPT)).toBe(false);
    expect(res.text).toContain('synthesized report');
  });
});

describe('SA4E-454 dot 8.5.2 Muc 1 — Nhánh B: aborted < 80% → thinking-cap continue (REAL loop)', () => {
  it('aborted @ 11.4K/32K: compact NOT called, promptTurn runs THINKING_CAP_CONTINUE_PROMPT', async () => {
    const compact = vi.fn(async () => ({ tokensBefore: 11400, tokensAfter: 5000, summary: '## Next Move\n- x' }));
    const host = scriptedHost([
      { text: 'FINAL REPORT: FINDINGS: 1 — b.ts:10 real', toolCalls: [], stopReason: 'stop', usedTokens: 11800 },
    ], compact);
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [{ name: 'read_code_block' }], stopReason: 'aborted', usedTokens: 11400 },
      { turnOrigin: 'peer' }, undefined, undefined, ctxOf(32768),
    );
    expect(compact).not.toHaveBeenCalled();
    // call #1 = the thinking-cap continue; call #2 = the forced report turn
    // (the continued turn stopped cleanly with a real report → no synthesis).
    expect(host.promptTurn).toHaveBeenCalledTimes(2);
    expect(host.promptTurn.mock.calls[0][0]).toBe(THINKING_CAP_CONTINUE_PROMPT);
    expect(res.text).toContain('FINDINGS: 1');
  });

  it('a SECOND abort (thinkingCapContinues === 1) ends the loop into synthesis', async () => {
    const compact = vi.fn(async () => ({ tokensBefore: 11400, tokensAfter: 5000, summary: 'x' }));
    const host = scriptedHost([
      { text: '', toolCalls: [{ name: 'read_code_block' }], stopReason: 'aborted', usedTokens: 11600 },
      { text: 'FINAL: forced synthesis report', toolCalls: [], stopReason: 'stop', usedTokens: 12000 },
    ], compact);
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [{ name: 'read_code_block' }], stopReason: 'aborted', usedTokens: 11400 },
      { turnOrigin: 'peer' }, undefined, undefined, ctxOf(32768),
    );
    expect(compact).not.toHaveBeenCalled();
    expect(host.promptTurn).toHaveBeenCalledTimes(2);
    expect(res.text).toContain('forced synthesis report');
  });
});