/**
 * SA4E-445 Vòng 2 (P1) — REPLAY of the KK6 pivot: the INTERMEDIATE synthesis
 * turn is SKIPPED when the worker was ALREADY CUT during the exploration.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1): 16/17 workers ran TWO aborted turns in a
 * row — the `explore` worker was cut by JJ12, it STILL ran the intermediate
 * synthesis turn (3.600 thinking chars ≈ 50 s), that turn was cut again, and
 * only then the forced report turn (`thinkingLevel: 'off'`, 27 s, 0 `<think>`)
 * wrote the report. The intermediate turn was cut for NOTHING: ≈50 s of the
 * wall-clock per worker (≈50% of it).
 *
 * THE PIVOT (Quy tắc Pivot mục 3.2 of TARGET-AND-HEURISTIC-PLAN.md L108-113):
 * a worker that was already cut goes STRAIGHT to the ONE report-only turn
 * (`lockAllTools: true` ⇒ the host turns the thinking OFF — KK1 — and
 * `abortOnCap: false` ⇒ the cap can NOT kill it). The forced turn is NOT
 * removed: it is the turn that WRITES the report.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { shouldSkipIntermediateSynthesis } from '../peer/worker-work-loop-policy.js';
// SA4E-454 dot 8.4: the old WORKER_EXPLORE_MAX_THINKING_CHARS constant is gone —
// the cap IS the proportional SSOT formula (8.000 chars at 16K, byte-comparable).
import { proportionalThinkingCapChars, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import type { WorkerFinalResult, WorkerLoopState } from '../peer/worker-work-loop-types.js';

/** The report a healthy worker writes. */
const REPORT: WorkerFinalResult = { text: 'backend/src/a.ts:1 — crash\nFINDINGS: 1', toolCalls: [] };

/** The minimal worker-loop state (the synthesis turn merges into it). */
function loopState(over: Partial<WorkerLoopState> = {}): WorkerLoopState {
  return {
    result: { text: '', toolCalls: [] },
    totalTools: 0, checkpoints: 0, startedAt: Date.now(), usedTokens: 0, ...over,
  } as WorkerLoopState;
}

/** A host that RECORDS every turn (the prompt + the options of the turn). */
function recordingHost(replies: WorkerFinalResult[]) {
  const calls: Array<{ prompt: string; opts?: unknown }> = [];
  const promptTurn = vi.fn(async (text: string, opts?: unknown) => {
    calls.push({ prompt: text, opts });
    return replies.shift() ?? REPORT;
  });
  return { host: { promptTurn, abort: vi.fn(async () => undefined) }, calls, promptTurn };
}

/** A temp workspace (the forced prompt reads the ledger of the session). */
function tempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-kk6-'));
}

describe('SA4E-445 Vòng 2 — KK6: the intermediate synthesis turn is SKIPPED', () => {
  it('REPLAY 6b8fcb54: a worker cut by the output budget runs ONE report-only turn', async () => {
    const { host, calls, promptTurn } = recordingHost([REPORT]);
    const state = loopState({ result: { text: '', toolCalls: [], stopReason: 'length' } });
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(true);
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(calls[0]?.opts).toMatchObject({ synthesisMode: true, lockAllTools: true });
  });

  it('REPLAY 6b8fcb54: a worker stopped by the headroom brake runs ONE report-only turn', async () => {
    const { host, calls, promptTurn } = recordingHost([REPORT]);
    const state = loopState({ result: { text: '', toolCalls: [], tripReason: 'TOKEN_HEADROOM_REACHED' } });
    await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(calls[0]?.opts).toMatchObject({ synthesisMode: true, lockAllTools: true });
  });

  it('REPLAY 6b8fcb54: the forced turn keeps the SCOPE + the verified files', async () => {
    const root = tempWorkspace();
    const { host, calls } = recordingHost([REPORT]);
    const state = loopState({ result: { text: '', toolCalls: [], stopReason: 'length' } });
    await runSynthesisTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, {
      workspaceRoot: root, scope: 'backend/src/modules/pega/semantic',
    });
    expect(calls[0]?.prompt).toContain('SCOPE: backend/src/modules/pega/semantic');
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('a NORMAL worker keeps the OLD behaviour (the synthesis turn runs first)', async () => {
    const { host, calls, promptTurn } = recordingHost([REPORT]);
    const state = loopState();
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(false);
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(calls[0]?.opts).toMatchObject({ synthesisMode: true });
    expect(calls[0]?.opts).not.toHaveProperty('lockAllTools');
  });

  it('a NORMAL worker whose synthesis turn is cut still runs the forced turn (2 turns)', async () => {
    const { host, calls, promptTurn } = recordingHost([{ text: '', toolCalls: [], stopReason: 'length' }, REPORT]);
    const state = loopState();
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(true);
    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(calls[1]?.opts).toMatchObject({ synthesisMode: true, lockAllTools: true });
  });

  it('the predicate reads the REAL signals of the worker state', () => {
    const cut = loopState({ result: { text: '', toolCalls: [], stopReason: 'length' } });
    expect(shouldSkipIntermediateSynthesis(cut)).toBe(true);
    const aborted = loopState({ result: { text: '', toolCalls: [], stopReason: 'aborted' } });
    expect(shouldSkipIntermediateSynthesis(aborted)).toBe(true);
    const trip = loopState({ result: { text: '', toolCalls: [], tripReason: 'TOKEN_HEADROOM_REACHED' } });
    expect(shouldSkipIntermediateSynthesis(trip)).toBe(true);
    const budget = loopState({ budgetStop: { kind: 'time', limit: 1, used: 1 } });
    expect(shouldSkipIntermediateSynthesis(budget)).toBe(true);
    // The small-tier exploration thinking hit its cap (8.000 chars).
    const capped = loopState({ lastThinking: 'x'.repeat(proportionalThinkingCapChars(usableFromNCtx(16384))) });
    expect(shouldSkipIntermediateSynthesis(capped, { nCtx: 16384 })).toBe(true);
    // A HEALTHY worker never skips the synthesis turn.
    expect(shouldSkipIntermediateSynthesis(loopState())).toBe(false);
  });
});
