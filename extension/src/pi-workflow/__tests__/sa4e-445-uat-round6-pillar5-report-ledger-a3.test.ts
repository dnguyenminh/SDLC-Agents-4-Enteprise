/**
 * SA4E-445 Vòng 6 — WP5 (BẢN VÁ BỔ SUNG) — the HOST trip banner must live in
 * BOTH channels the report reads.
 *
 * THE REGRESSION (found by the SM review): P0-1 made the report read
 * `finalStepText` ONLY when the turn called a tool — but the host wrote its
 * trip banner (`⚠️ ...`) into `collector.text` ONLY ⇒ a turn that tripped
 * AFTER a tool call LOST the notice entirely (the user got an empty reply;
 * `turn-guards.test.ts` + `turn-pump-post-trip.test.ts` went RED).
 *
 * THE FIX (at the SOURCE — `turn-pump-session.ts::markTripped`): the banner
 * is SYSTEM text (the host's trip notice), NOT the model's pre-tool
 * narration ⇒ it is appended to the post-tool channel too.
 * `reportChannelText` is NOT relaxed — P0-1 stands (an empty final step of a
 * NON-tripped turn is still an empty report ⇒ the fallback report answers).
 *
 * Every test drives the REAL host path (`createSessionPromptTurn` → the real
 * guards → the real report channel) — never a mock of the host.
 */
import { describe, it, expect, vi } from 'vitest';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';

/** The narration the model wrote BEFORE the tool call (the pre-tool text). */
const NARRATION = 'Tôi sẽ đọc file để kiểm tra lỗi.';

/** The final report the model wrote AFTER the last tool call. */
const FINAL_REPORT = '## BÁO CÁO\n\n- Không có lỗi nào được xác nhận.';

/** The text delta event of the model. */
const textDelta = (delta: string): unknown =>
  ({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } });

/** The tool-call START event (it RESETS the post-tool channel). */
const toolStart = (i: number): unknown =>
  ({ type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/projects/missing.ts' } });

/** The tool-call END event (a failing read — the doom-loop trip). */
const toolEnd = (i: number): unknown =>
  ({ type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/projects/missing.ts' }, isError: true, result: 'ENOENT: no such file or directory' });

/** A session that replays a scripted event list, then aborts like the SDK. */
function scriptedSession(onPrompt: (emit: (e: unknown) => void) => void) {
  let subscriber: ((e: unknown) => void) | undefined;
  let abortCalled = false;
  const session = {
    subscribe: (fn: (e: unknown) => void) => { subscriber = fn; return () => { subscriber = undefined; }; },
    prompt: vi.fn(async () => {
      onPrompt((e) => subscriber?.(e));
      if (abortCalled) {
        const err = new Error('This operation was aborted');
        err.name = 'AbortError';
        throw err;
      }
    }),
    abort: vi.fn(async () => { abortCalled = true; }),
  };
  return session;
}

/** The REAL prompt turn of a session (the full host path, no workspaceRoot). */
function promptTurnOf(session: unknown) {
  const budget = resolveContextBudget({ modelId: 'test-model', nCtxDetected: 16384 });
  return createSessionPromptTurn(session, 'small', budget, () => undefined);
}

describe('SA4E-445 Vòng 6 — WP5 fix: the host trip banner survives the tool-call report', () => {
  it('(a) a turn that TRIPS after a tool call still delivers the banner', async () => {
    const session = scriptedSession((emit) => {
      emit(textDelta(NARRATION));
      for (let i = 1; i <= 3; i++) { emit(toolStart(i)); emit(toolEnd(i)); }
    });
    const res = await promptTurnOf(session)('review this file');
    expect(res.toolCalls.length).toBeGreaterThan(0);
    expect(res.text).toContain('⚠️');
    expect(res.text).toContain('Turn aborted by Circuit Breaker');
    // P0-1 still holds: the pre-tool narration is NOT part of the report.
    expect(res.text).not.toContain(NARRATION);
  });

  it('(b) a turn that TRIPS with NO tool call still delivers the banner', async () => {
    const session = scriptedSession((emit) => {
      emit(textDelta(NARRATION));
      // END-only events: the guard trips, but the collector records NO call.
      for (let i = 1; i <= 3; i++) emit(toolEnd(i));
    });
    const res = await promptTurnOf(session)('review this file');
    expect(res.toolCalls).toHaveLength(0);
    expect(res.text).toContain('⚠️');
    expect(res.text).toContain('Circuit Breaker');
  });

  it('(c) NO trip + a tool call + an empty final step ⇒ the report is EMPTY (P0-1)', async () => {
    const session = scriptedSession((emit) => {
      emit(textDelta(NARRATION));
      emit(toolStart(1));
      emit(toolEnd(1));
    });
    const res = await promptTurnOf(session)('review this file');
    expect(res.toolCalls.length).toBeGreaterThan(0);
    expect(res.text).toBe('');
  });

  it('(d) a tool call + text AFTER it ⇒ the report is that text (no pre-tool narration)', async () => {
    const session = scriptedSession((emit) => {
      emit(textDelta(NARRATION));
      emit(toolStart(1));
      emit(toolEnd(1));
      emit(textDelta(FINAL_REPORT));
    });
    const res = await promptTurnOf(session)('review this file');
    expect(res.text).toContain('BÁO CÁO');
    expect(res.text).not.toContain(NARRATION);
  });
});
