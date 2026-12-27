/**
 * SA4E-454 m3 Bug #4 — the VERIFIER exploration budget: 20 tool calls OR
 * 240_000 ms, then the loop stops and the verdict synthesis turn runs
 * straight away (findings not yet re-verified stay UNVERIFIED — never
 * blank). The Doer budgets are unchanged (100%).
 *
 * UAT 2026-12-14: the round-2 verifier ran 16+ minutes with 50+ tool calls
 * on ONE scope (113 report lines) before the coordinator saw anything.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runWorkerWorkLoop } from '../worker-work-loop.js';
import { budgetStop, budgetStopNote } from '../worker-work-loop-budget.js';
import { resetPeerStopped } from '../peer-stop.js';
import { hostOf, tool, WS } from './helpers/sa4e-445-worker-budget-fixtures.js';

const TOOLS_ENV = 'SDLC_VERIFIER_MAX_TOOL_CALLS';
const TIME_ENV = 'SDLC_VERIFIER_TIME_BUDGET_MIN';
const FORCED_MARK = 'STOP internal monologue NOW';

beforeEach(() => {
  delete process.env[TOOLS_ENV];
  delete process.env[TIME_ENV];
  resetPeerStopped();
});

afterEach(() => {
  delete process.env[TOOLS_ENV];
  delete process.env[TIME_ENV];
  resetPeerStopped();
});

describe('SA4E-454 m3 Bug #4 — budgetStop: the verifier branches', () => {
  it('verifier: 20 tool calls → kind "tools" with limit 20', () => {
    const calls = Array.from({ length: 20 }, (_, i) => tool(`src/f${i}.ts`));
    const stop = budgetStop(Date.now(), { text: 'x', toolCalls: calls }, { isVerifier: true });
    expect(stop).toMatchObject({ kind: 'tools', limit: 20, used: 20 });
  });

  it('verifier: 241s elapsed → NO time stop by default (progress budget only)', () => {
    expect(budgetStop(Date.now() - 241_000, { text: 'x' }, { isVerifier: true })).toBeUndefined();
  });

  it('verifier: the time cap still applies when ops opt in (SDLC_VERIFIER_TIME_BUDGET_MIN=4)', () => {
    process.env.SDLC_VERIFIER_TIME_BUDGET_MIN = '4';
    try {
      const stop = budgetStop(Date.now() - 241_000, { text: 'x' }, { isVerifier: true });
      expect(stop).toMatchObject({ kind: 'time', limit: 240_000 });
    } finally { delete process.env.SDLC_VERIFIER_TIME_BUDGET_MIN; }
  });

  it('doer: 100 tool calls + 241s elapsed → undefined (budget 100% unchanged)', () => {
    const calls = Array.from({ length: 100 }, () => tool('src/same.ts'));
    expect(budgetStop(Date.now() - 241_000, { text: 'x', toolCalls: calls }, {})).toBeUndefined();
    expect(budgetStop(Date.now(), { text: 'x', toolCalls: calls }, { isVerifier: false })).toBeUndefined();
  });

  it('the tools-stop note marks not-yet-verified findings as UNVERIFIED', () => {
    expect(budgetStopNote({ kind: 'tools', limit: 20, used: 20 })).toContain('UNVERIFIED');
  });
});

describe('SA4E-454 m3 Bug #4 — the worker loop honours the verifier cap', () => {
  it('verifier: stops exploring at the tool-call cap → verdict synthesis turn', async () => {
    process.env[TOOLS_ENV] = '4';
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(FORCED_MARK)) {
        return { text: 'VERDICT: F1 CONFIRMED; F2 UNVERIFIED (not re-checked)', toolCalls: [] };
      }
      return { text: '', toolCalls: [tool('src/a.ts'), tool('src/b.ts')], stopReason: 'batch-budget-reached' };
    });
    const first = { text: '', toolCalls: [tool('src/a.ts')], stopReason: 'batch-budget-reached' };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-verifier', workspaceRoot: WS, isVerifier: true },
    );

    expect(result.text).toContain('VERDICT');
    expect(result.text).toContain('WORKER BUDGET STOP');
    expect(result.text).toContain('tool-call budget');
    // 2 batch continuations, then the ONE forced verdict turn (no waste).
    expect(promptTurn.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('doer: the same batch-checkpoint script never hits a tools cap', async () => {
    process.env[TOOLS_ENV] = '4'; // must be IGNORED for a Doer
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(FORCED_MARK)) return { text: 'FINAL REPORT doer', toolCalls: [] };
      return { text: '', toolCalls: [tool('src/a.ts'), tool('src/b.ts')], stopReason: 'batch-budget-reached' };
    });
    const first = { text: '', toolCalls: [tool('src/a.ts')], stopReason: 'batch-budget-reached' };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-doer', workspaceRoot: WS },
    );

    expect(result.text).not.toContain('tool-call budget');
    expect(promptTurn.mock.calls.length).toBeGreaterThan(3); // checkpoint continuations run
  });
});
