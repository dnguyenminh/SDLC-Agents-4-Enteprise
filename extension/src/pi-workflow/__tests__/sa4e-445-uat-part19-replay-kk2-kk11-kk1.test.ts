/**
 * SA4E-445 PHẦN 19 — the REPLAY of the REAL UAT cases of session
 * `da53d44b-b6dc-4439-81f7-a72237c88751` (2026-12-03, 14 tabs).
 *
 * The excerpts are COPIED VERBATIM from the artifacts of that session; the
 * test NEVER reads `.pi/sessions` at runtime (the replay is deterministic).
 *
 * ARTEFACTS: the coordinator transcript
 * `2026-12-03T11-12-06-576Z_01a23b9a-bdb0-716b-9f1a-3733c7a40541.jsonl`, the
 * worker transcript `2026-12-03T11-12-20-541Z_01a23b9a-f43c-716b-9f1a-373711a7d5aa.jsonl`
 * (tab `48101621-a4ce-47ae-b6b8-a9f8454a93cd`) and the session's
 * `worker-findings-index.json` (13 rows; NO `verified-findings.json`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEFAULT_THINKING_LEVEL } from '../../pi-agent/thinking-level-mapper.js';
import { shouldContinueLoop } from '../pi-workflow-adapter/stream-loop-continuation.js';
import { finishLoop } from '../pi-workflow-adapter/stream-loop-recovery.js';
import { runOwnTurn } from '../session-host/turn-executor-run.js';
import { createTurnState } from '../session-host/turn-executor-state.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { WORKER_SYNTHESIS_THINKING_CHARS, runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { WORKER_SYNTHESIS_MAX_THINKING_CHARS } from '../peer/worker-thinking-cap.js';
import { SMALL_BUDGET } from './helpers/sa4e-445-bb-fixtures.js';
import type { StreamLoopState, TurnSignal } from '../pi-workflow-adapter/stream-loop-turn-state.js';
import type { ThinkingContinuationCtx } from '../pi-workflow-adapter/thinking-budget-cap.js';
import type { WorkerFinalResult, WorkerLoopState } from '../peer/worker-work-loop-types.js';

const SESSION_ID = 'da53d44b-b6dc-4439-81f7-a72237c88751';

/** The REAL coordinator transcript excerpts (verbatim). */
const COORD = {
  file: '2026-12-03T11-12-06-576Z_01a23b9a-bdb0-716b-9f1a-3733c7a40541.jsonl',
  model: 'lmstudio/qwen-text', thinkingLevel: 'medium', silentMinutes: 40.1,
  /** `[8]` — the FIRST cap trip: the turn was aborted at the cap (4.001c). */
  trip1: { ordinal: 8, stopReason: 'aborted', durMs: 80085, thinkLen: 4001, textLen: 0 },
  /** `[23]` — the SECOND cap trip: the LAST message of the tab (4.008c, 0 text). */
  trip2: { ordinal: 23, stopReason: 'aborted', durMs: 31889, thinkLen: 4008, textLen: 0 },
};

/** The REAL worker transcript excerpts of tab `48101621` (verbatim). */
const WORKER = {
  file: '2026-12-03T11-12-20-541Z_01a23b9a-f43c-716b-9f1a-373711a7d5aa.jsonl',
  tabId: '48101621-a4ce-47ae-b6b8-a9f8454a93cd', thinkingLevel: 'medium',
  /** `[20]` — the synthesis turn, CUT at the 2.400c cap (0 text, aborted). */
  synthesis: { ordinal: 20, stopReason: 'aborted', durMs: 55581, thinkLen: 2410, textLen: 0 },
  /** `[23]` — the FORCED turn: 10.152c of reasoning at `thinkingLevel: medium`. */
  forced: { ordinal: 23, stopReason: 'stop', rawStopReason: 'stop', durMs: 200280, thinkLen: 10152, textLen: 2163, outputTokens: 2946 },
};

/** The REAL findings-index row of `48101621` (the KK4 lane — noted, NOT fixed here). */
const WORKER_ROW = {
  kbId: 652892, role: 'sa-agent', scope: 'sa-agent → backend/src/modules/pega/expression', round: 1, verifier: false,
  chars: 2218, createdAt: '2026-12-03T11:17:55.358Z', workerTabId: WORKER.tabId, taskKbId: 652876,
  verifiedCount: 0, declaredCount: 0, verified: false,
  systemCheck: '[SYSTEM-CHECK UNVERIFIED — findings not validated against workspace]',
};

/** The REAL findings-index rows of the coordinator session (2 of the 13). */
const COORD_ROWS = [
  { ...WORKER_ROW },
  { kbId: 652893, role: 'sa-agent', scope: 'sa-agent → extension/src/pi-workflow/peer/models', round: 1, verifier: false,
    chars: 560, createdAt: '2026-12-03T11:19:02.000Z', workerTabId: '10235dce-61ad-4ea4-ae46-da4278e755b4',
    verifiedCount: 0, verified: true, error: 'GAP — synthesis truncated after reading 9 files' },
];

/** The state of a coordinator turn that starts with 3 continuations. */
function makeState(over: Partial<StreamLoopState<any>> = {}): StreamLoopState<any> {
  return { nodeId: 'pi', turnStart: Date.now(), maxBatches: 3, promptText: 'task', streamId: 'stream-1',
    attemptOpts: {}, continuesLeft: 3, batchIndex: 0, hasSynthesized: false, totalToolCalls: 0,
    continuationPrompts: [], loopKinds: [], lastSawToken: false, lastThinkingChars: 0, totalThinkingCapTrips: 0,
    guard: { isTripped: () => false } as any, ...over };
}

/** The signal of a thinking-cap trip with the REAL thinking length. */
const capSignal = (thinkLen: number): TurnSignal => ({ loopKind: 'thinking', loopReason: 'thinking_budget_exceeded', turnThinkingChars: thinkLen, sawToken: true, live: true });

/** The continuation context of the coordinator. */
const coordinatorCtx = (): ThinkingContinuationCtx => ({ isCoordinator: true, recallExhausted: false, groundedFindings: '' });

/** A fake SDK session that records the thinking-level changes + their order. */
function fakeSession(over: Record<string, unknown> = {}) {
  const order: string[] = [];
  let level = 'medium';
  return { id: 'pi-replay', sessionId: 'pi-replay', subscribe: vi.fn(() => () => undefined),
    prompt: vi.fn(async () => { order.push('prompt'); }), abort: vi.fn(async () => undefined),
    get thinkingLevel(): string { return level; },
    setThinkingLevel: vi.fn((next: string) => { level = next; order.push(`level:${next}`); }), order, ...over };
}

/** The turn state of one session host (the fake SDK session inside). */
const turnStateOf = (session: unknown) => createTurnState({ session, tier: 'small', budget: SMALL_BUDGET, getFile: () => undefined });

/** The FORCED (report-only) options of a turn. */
const FORCED = { turnOrigin: 'peer' as const, synthesisMode: true, lockAllTools: true };

describe('SA4E-445 PHẦN 19 — REPLAY coord da53d44b — KK2 (the coordinator cap chain)', () => {
  it('replay coord da53d44b [8]+[23]: the chain ends with a REFUSED 3rd trip, never an abort', () => {
    const state = makeState();
    const ctx = coordinatorCtx();
    expect(shouldContinueLoop(state, capSignal(COORD.trip1.thinkLen), ctx)).toBe(true);
    expect(state.continuesLeft).toBe(2);
    expect(shouldContinueLoop(state, capSignal(COORD.trip2.thinkLen), ctx)).toBe(true);
    expect(ctx.abortOnCap).toBe(false);
    expect(state.continuesLeft).toBe(0);
    expect(shouldContinueLoop(state, capSignal(COORD.trip2.thinkLen), ctx)).toBe(false);
    // The EXCERPT is the bug condition: `stop=aborted` + 0 text ⇒ NO report.
    expect(COORD.trip2.stopReason).toBe('aborted');
    expect(COORD.trip2.textLen).toBe(0);
    expect(COORD.silentMinutes).toBeGreaterThan(40);
  });

  it('replay coord da53d44b: the REAL index (13 rows, 0 verified) answers the aborted tab', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-replay-'));
    const dir = path.join(ws, '.code-intel', 'sessions', SESSION_ID);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), JSON.stringify({ entries: COORD_ROWS }, null, 2));
    const emitted: string[] = [];
    const streamHandler = { emitToken: (_n: string, t: string) => { emitted.push(t); }, emitComplete: () => undefined, emitThinking: () => undefined };
    const input = { sessionId: SESSION_ID, workspaceRoot: ws, originalTask: 'review', nodeId: 'pi', initialPrompt: 'task',
      firstStreamId: 'stream-1', maxContinues: 3, maxBatchBudgetContinues: 3, timeoutMs: 60000, onToolEvent: vi.fn(),
      abortActiveSession: vi.fn(), promptTurn: vi.fn(), streamHandler: streamHandler as any };
    const state = makeState({ lastRes: { text: '', stopReason: 'aborted' }, lastLoopReason: 'thinking_budget_exceeded' });
    const outcome = await finishLoop(input as any, state);
    expect(outcome.kind === 'done' ? String(outcome.res?.text ?? '') : '').toContain('sa-agent → backend/src/modules/pega/expression');
    expect(emitted.join('\n')).toContain('GAP — synthesis truncated after reading 9 files');
    fs.rmSync(ws, { recursive: true, force: true });
  });
});

describe('SA4E-445 PHẦN 19 — REPLAY worker 48101621 — KK1 (the forced report turn)', () => {
  it('replay worker 48101621 [23]: the forced turn thinks OFF and restores the level', async () => {
    const session = fakeSession();
    await runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined, FORCED);
    expect(session.order[0]).toBe('level:off');
    expect(session.order[1]).toBe('prompt');
    expect(session.thinkingLevel).toBe('medium');
    // The EXCERPT: the forced turn burned 10.152c of reasoning at `medium` for
    // 200.3s ⇒ the report was squeezed out of the output budget.
    expect(WORKER.thinkingLevel).toBe('medium');
    expect(WORKER.forced.thinkLen).toBeGreaterThan(WORKER.synthesis.thinkLen * 4);
    expect(WORKER.forced.durMs).toBeGreaterThan(200000);
    // The INDEX row of that worker (the KK4 lane — noted, NOT fixed here).
    expect(WORKER_ROW.workerTabId).toBe(WORKER.tabId);
    expect(WORKER_ROW.declaredCount).toBe(0);
    expect(WORKER_ROW.systemCheck).toBe('[SYSTEM-CHECK UNVERIFIED — findings not validated against workspace]');
  });

  it('replay worker 48101621 [23]: the level is restored even when the turn throws', async () => {
    const session = fakeSession({ prompt: vi.fn(async () => { throw new Error('provider exploded'); }) });
    await expect(runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined, FORCED)).rejects.toThrow('provider exploded');
    expect(session.setThinkingLevel).toHaveBeenCalledWith('off');
    expect(session.thinkingLevel).toBe('medium');
  });

  it('replay worker 48101621 [23]: a provider WITHOUT the seam still runs (fail-open)', async () => {
    const session = fakeSession({ setThinkingLevel: undefined });
    const result = await runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined, FORCED);
    expect(result).toBeDefined();
    expect(session.prompt).toHaveBeenCalledTimes(1);
  });

  it('replay worker 48101621 [23]: a provider WITHOUT the getter is restored to the DEFAULT level', async () => {
    // NO `thinkingLevel` getter ⇒ the previous level is UNKNOWN ⇒ never stuck at 'off'.
    const session = fakeSession({ thinkingLevel: undefined });
    await runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined, FORCED);
    expect(session.order).toEqual(['level:off', 'prompt', `level:${DEFAULT_THINKING_LEVEL}`]);
  });

  it('replay worker 48101621: the small-tier synthesis cap is 3.600c (not 2.400c)', async () => {
    expect(WORKER_SYNTHESIS_THINKING_CHARS).toBe(3600);
    expect(WORKER_SYNTHESIS_THINKING_CHARS).toBeGreaterThan(WORKER_SYNTHESIS_MAX_THINKING_CHARS);
    const abort = vi.fn(async () => undefined);
    const host = { abort, promptTurn: vi.fn(async (_t: string, _o?: unknown, _e?: unknown, onThinking?: (t: string) => void) => {
      onThinking?.('z'.repeat(WORKER_SYNTHESIS_MAX_THINKING_CHARS + 100));
      return { text: 'backend/src/a.ts:1 — crash\nFINDINGS: 1', toolCalls: [] } as WorkerFinalResult;
    }) };
    const state = { result: { text: '', toolCalls: [] }, totalTools: 0, checkpoints: 0, startedAt: Date.now(), usedTokens: 0 } as WorkerLoopState;
    await runSynthesisTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, { nCtx: 16384 });
    // 2.500c < 3.600c ⇒ the turn is NOT cut ⇒ the report survives.
    expect(abort).not.toHaveBeenCalled();
    expect(state.result.text).toContain('FINDINGS: 1');
  });
});

describe('SA4E-445 PHẦN 19 — REPLAY worker 48101621 — KK11 (the portability)', () => {
  let ws = '';
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-replay-kk11-')); });
  afterEach(() => { if (ws) fs.rmSync(ws, { recursive: true, force: true }); });
  it('replay worker 48101621: the disk check is <250ms and still reports the ghost citation', () => {
    const t0 = performance.now();
    const result = verifyFinding('FINDINGS: 1\n- Found: ghost/none.ts:10 — hallucinated', ws);
    expect(performance.now() - t0).toBeLessThan(250);
    expect(result.verified).toBe(false);
  });
});
