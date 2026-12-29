/**
 * SA4E-445 PHẦN 19 — `KK2` — the coordinator NEVER dies silently at its 2nd
 * thinking cap.
 *
 * LIVE EVIDENCE (UAT `da53d44b-b6dc-4439-81f7-a72237c88751`, coordinator
 * transcript `2026-12-03T11-12-06-576Z_01a23b9a-bdb0-716b-9f1a-3733c7a40541.jsonl`):
 *   - cap trip #1 at `[8]` (`thinkLen = 4.001c`) → the loop continued;
 *   - cap trip #2 at `[23]` (`11:52:44Z`, `thinkLen = 4.008c`, `stop=aborted`)
 *     → the loop returned `{ allow: false }` BEFORE the `abortOnCap = false`
 *     lines ⇒ the turn was aborted and the user got **0 final report after
 *     40 minutes** of wall-clock.
 *
 * ROOT CAUSE (`pi-workflow-adapter/stream-loop-should-continue.ts`): the
 * "last continuation" test was INVERTED (`if (state.continuesLeft > 1) return
 * { allow: false, done: true }`). A coordinator that starts with
 * `continuesLeft = 3` has `continuesLeft = 2` at its 2nd cap ⇒ the inverted
 * branch fired and the coordinator was killed.
 *
 * AC (blueprint PHẦN 19, `KK2`):
 *   1. trip #1 continues (`continuesLeft = 2`), trip #2 returns `true` AND
 *      sets `ctx.abortOnCap = false` + `signal.abortOnCap = false` +
 *      `continuesLeft = 0`, trip #3 is REFUSED (not aborted);
 *   2. the regression case `continuesLeft = 1` still passes;
 *   3. the recovery ALWAYS emits the REAL aggregate report (the findings
 *      index + the verified findings) — never a silent `stop=aborted`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { shouldContinueLoop, MAX_COORDINATOR_THINKING_CAPS } from '../pi-workflow-adapter/stream-loop-continuation.js';
import { finishLoop } from '../pi-workflow-adapter/stream-loop-recovery.js';
import type { StreamLoopState, TurnSignal } from '../pi-workflow-adapter/stream-loop-turn-state.js';
import type { ThinkingContinuationCtx } from '../pi-workflow-adapter/thinking-budget-cap.js';
import type { StreamLoopTurnInput } from '../pi-workflow-adapter/session-turn-types.js';

const CAP = MAX_COORDINATOR_THINKING_CAPS;

/** The state of a coordinator turn (3 continuations by default). */
function makeState(over: Partial<StreamLoopState<any>> = {}): StreamLoopState<any> {
  return {
    nodeId: 'pi', turnStart: Date.now(), maxBatches: 3, promptText: 'task', streamId: 'stream-1',
    attemptOpts: {}, continuesLeft: 3, batchIndex: 0, hasSynthesized: false, totalToolCalls: 0,
    continuationPrompts: [], loopKinds: [], lastSawToken: false, lastThinkingChars: 0,
    totalThinkingCapTrips: 0, guard: { isTripped: () => false } as any, ...over,
  };
}

/** The signal of a thinking-cap trip. */
function makeSignal(): TurnSignal {
  return {
    loopKind: 'thinking', loopReason: 'thinking_budget_exceeded', turnThinkingChars: 4008,
    sawToken: true, live: true,
  };
}

/** The continuation context of the coordinator. */
function coordinatorCtx(over: Partial<ThinkingContinuationCtx> = {}): ThinkingContinuationCtx {
  return { isCoordinator: true, recallExhausted: false, groundedFindings: '', ...over };
}

describe('SA4E-445 PHẦN 19 — KK2 — the coordinator cap chain (UAT da53d44b)', () => {
  it('AC#1 trip #1: the coordinator CONTINUES (continuesLeft 3 → 2) and the cap is counted', () => {
    const state = makeState();
    const signal = makeSignal();
    const ctx = coordinatorCtx();
    expect(shouldContinueLoop(state, signal, ctx)).toBe(true);
    expect(state.totalThinkingCapTrips).toBe(1);
    expect(state.continuesLeft).toBe(2);
    // Trip #1 is BELOW the cap ⇒ the no-abort decision is NOT taken yet.
    expect(ctx.abortOnCap).toBeUndefined();
    expect(signal.abortOnCap).toBeUndefined();
  });

  it('AC#1 trip #2: ONE final non-abortable turn (abortOnCap=false, continuesLeft=0)', () => {
    const state = makeState({ continuesLeft: 2, totalThinkingCapTrips: 1 });
    const signal = makeSignal();
    const ctx = coordinatorCtx();
    expect(shouldContinueLoop(state, signal, ctx)).toBe(true);
    expect(ctx.abortOnCap).toBe(false);
    expect(signal.abortOnCap).toBe(false);
    expect(state.continuesLeft).toBe(0);
    expect(state.totalThinkingCapTrips).toBe(CAP);
  });

  it('AC#1 trip #3: the budget is EXHAUSTED ⇒ REFUSED (never a silent abort)', () => {
    const state = makeState({ continuesLeft: 0, totalThinkingCapTrips: CAP });
    const signal = makeSignal();
    const ctx = coordinatorCtx();
    expect(shouldContinueLoop(state, signal, ctx)).toBe(false);
    // A refusal is NOT an abort: the no-abort decision survives the refusal.
    expect(ctx.abortOnCap).toBeUndefined();
    expect(state.continuesLeft).toBe(0);
  });

  it('AC#2 regression: continuesLeft = 1 is still allowed with abortOnCap = false', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: CAP - 1 });
    const signal = makeSignal();
    const ctx = coordinatorCtx();
    expect(shouldContinueLoop(state, signal, ctx)).toBe(true);
    expect(ctx.abortOnCap).toBe(false);
    expect(signal.abortOnCap).toBe(false);
    expect(state.continuesLeft).toBe(0);
    expect(state.totalThinkingCapTrips).toBe(CAP);
  });

  it('guard: continuesLeft = 0 is denied (no continuation at all)', () => {
    const state = makeState({ continuesLeft: 0 });
    expect(shouldContinueLoop(state, makeSignal(), coordinatorCtx())).toBe(false);
  });

  it('guard: a NON-coordinator turn is unchanged (the cap rule is coordinator-only)', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: CAP });
    const ctx = coordinatorCtx({ isCoordinator: false });
    expect(shouldContinueLoop(state, makeSignal(), ctx)).toBe(true);
    expect(ctx.abortOnCap).toBeUndefined();
    expect(state.continuesLeft).toBe(0);
  });

  it('guard: recallExhausted = true is still denied even at the cap (X8 safety)', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: CAP - 1 });
    const ctx = coordinatorCtx({ recallExhausted: true });
    expect(shouldContinueLoop(state, makeSignal(), ctx)).toBe(false);
    expect(state.continuesLeft).toBe(1);
  });
});

describe('SA4E-445 PHẦN 19 — KK2 — the recovery NEVER ends the tab silently', () => {
  let ws = '';
  const sessionId = 'da53d44b-b6dc-4439-81f7-a72237c88751';

  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-kk2-')); });
  afterEach(() => { if (ws) fs.rmSync(ws, { recursive: true, force: true }); });

  it('AC#3: the REAL aggregate report (index + verified findings) answers the aborted tab', async () => {
    seedLedgers(ws, sessionId);
    const emitted: string[] = [];
    const completed: string[] = [];
    const input = makeInput(sessionId, ws, emitted, completed);
    const state = makeState({ lastRes: { text: '', stopReason: 'aborted' }, lastLoopReason: 'thinking_budget_exceeded' });
    const outcome = await finishLoop(input, state);
    expect(outcome.kind).toBe('done');
    const text = outcome.kind === 'done' ? String(outcome.res?.text ?? '') : '';
    expect(text).toContain('F-01');
    expect(text).toContain('backend/src/modules/pega/expression/ExprOperators.ts');
    expect(emitted.join('\n')).toContain('F-01');
    // The interrupted stream is closed (the UI waits for its `complete`).
    expect(completed).toContain('stream-1');
  });

  it('AC#3: no findings on disk ⇒ no fabricated report (the honest exhausted outcome)', async () => {
    const emitted: string[] = [];
    const completed: string[] = [];
    const input = makeInput(sessionId, ws, emitted, completed);
    const state = makeState({ lastRes: { text: '', stopReason: 'aborted' }, lastLoopReason: 'thinking_budget_exceeded' });
    const outcome = await finishLoop(input, state);
    expect(outcome.kind).toBe('done');
    expect(emitted.join('\n')).not.toContain('F-01');
  });
});

/** Write the two REAL ledgers of the coordinator session (index + verified). */
function seedLedgers(ws: string, sessionId: string): void {
  const dir = path.join(ws, '.code-intel', 'sessions', sessionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), JSON.stringify({
    entries: [{
      kbId: 501, role: 'sa-agent', scope: 'sa-agent → backend/src/modules/pega/expression', round: 1,
      verifier: false, chars: 128, createdAt: '2026-12-03T00:00:00.000Z', declaredCount: 1, verifiedCount: 1,
    }],
  }));
  fs.writeFileSync(path.join(dir, 'verified-findings.json'), JSON.stringify({
    findings: [{
      id: 'F-01', workerTabId: '2c9a3c64-a446-4e49-9018-cf931b8e65c5', role: 'sa-agent',
      scope: 'backend/src/modules/pega/expression', round: 1, verifiedAt: '2026-12-03T00:00:00.000Z',
      file_path: 'backend/src/modules/pega/expression/ExprOperators.ts', start_line: 71, end_line: 71,
      quoted_code: "throw new Error('DIVISION_BY_ZERO');", severity: 'HIGH',
      symptom: 'modulo by zero reports the wrong error code',
      root_cause: 'the modulo guard throws DIVISION_BY_ZERO instead of the domain error',
    }],
  }));
}

/** The input of the interrupted turn (the stream events are recorded). */
function makeInput(
  sessionId: string, ws: string, emitted: string[], completed: string[],
): StreamLoopTurnInput<any> {
  const streamHandler = {
    emitToken: (_node: string, text: string) => { emitted.push(text); },
    emitComplete: (_node: string, _ms: number, streamId?: string) => { completed.push(streamId ?? ''); },
    emitThinking: () => undefined,
  };
  return {
    sessionId, workspaceRoot: ws, originalTask: 'review the pega expression scope', nodeId: 'pi',
    initialPrompt: 'task', firstStreamId: 'stream-1', maxContinues: 3, maxBatchBudgetContinues: 3,
    timeoutMs: 60000, onToolEvent: vi.fn(), abortActiveSession: vi.fn(), promptTurn: vi.fn(),
    streamHandler: streamHandler as unknown as StreamLoopTurnInput<any>['streamHandler'],
  };
}
