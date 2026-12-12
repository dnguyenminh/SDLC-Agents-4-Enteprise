/**
 * SA4E-445 — the EVENT DISPATCH of the repetitive tool-call guard.
 *
 * It owns the tool-call budget, the token headroom and the batch boundaries.
 *
 * (Split out of repetitive-tool-call-guard.ts — one concern per file.)
 */
import { estimateResultTokens, estimateStringTokens, toolBudgetTripMessage, TOKEN_HEADROOM_REACHED_MESSAGE } from './dynamic-tool-budget.js';
import { handleToolEnd } from './repetitive-guard-doom.js';
import { liveContextTokensOf, resetFailureStreaks } from './repetitive-guard-state.js';
import { recordEvidenceResultBeforeCheckpoint } from './evidence-ledger-observe.js';
import type { GuardContext } from './repetitive-guard-context.js';
import type { GuardState } from './repetitive-guard-state.js';

/**
 * Trip when the token headroom is exhausted; true when the turn must stop.
 *
 * SA4E-445 JJ2/R5: measures the CALIBRATED live context when a `message_end`
 * reported real usage, falling back to the cumulative counter when it did not
 * (fail-open for providers without usage) — never the reverse.
 */
export function checkTokenHeadroom(ctx: GuardContext, toolName: string): boolean {
  const s = ctx.state;
  if (!ctx.enforceBudgets || ctx.usableBudget <= 0) return false;
  if ((liveContextTokensOf(s) / ctx.usableBudget) < ctx.headroomRatio) return false;
  ctx.trip(toolName, TOKEN_HEADROOM_REACHED_MESSAGE);
  // SA4E-445 P3: when the turn trips/aborts, close any in-flight calls so they
  // do not dangle forever in the transcript.
  ctx.hooks.onTurnAbort?.(ctx);
  return true;
}

/**
 * SA4E-445 BB5 — `submit_finding` is NEVER aborted mid-flight.
 *
 * LIVE EVIDENCE (session `75098fd8`): the brake fired on the tool START, so
 * the worker was killed WHILE it was recording the defect it had just found
 * (`submit_finding` was called 0/175 times). The recording costs ~150 tokens
 * and frees the burden of memory: the brake may fire AFTER it completed.
 */
function isSubmitFinding(toolName: string): boolean {
  return toolName === 'submit_finding';
}

/**
 * SA4E-445 FIX — close the tool call that was IN FLIGHT when the brake fired.
 *
 * The brake trips on `tool_execution_start` and aborts the session, so the SDK
 * never emits `tool_execution_end` for that call: the chat transcript kept the
 * entry `status: 'running'` FOREVER (14 dangling calls in 3 worker tabs,
 * UAT 2026-11-29). The synthetic `end` event closes it with the brake reason.
 */
function closeCallInFlight(ctx: GuardContext, callId: string, toolName: string, args: unknown, reason: string): void {
  if (!callId) return;
  const payload = args && typeof args === 'object' ? args as Record<string, unknown> : undefined;
  try {
    ctx.hooks.onToolEvent?.({ phase: 'end', id: callId, name: toolName, args: payload, isError: true, result: reason });
  } catch { /* closing a call must never break the guard */ }
}

/** Handle one tool_execution_start event. */
export function observeToolStart(ctx: GuardContext, e: Record<string, unknown>): void {
  const toolName = String(e.toolName ?? '?');
  const callId = String(e.toolCallId ?? '');
  if (ctx.enforceBudgets && ctx.state.totalToolCallsInTurn >= ctx.maxCalls) {
    const reason = toolBudgetTripMessage(ctx.maxCalls);
    ctx.trip(toolName, reason);
    ctx.hooks.onTurnAbort?.(ctx);
    closeCallInFlight(ctx, callId, toolName, e.args, reason);
    return;
  }
  ctx.digest.observeStart(e);
  ctx.state.usedTokens += estimateStringTokens(e.args);
  // SA4E-445 BB5: the brake never kills a `submit_finding` in flight.
  if (!isSubmitFinding(toolName) && ctx.checkTokenHeadroom(toolName)) {
    closeCallInFlight(ctx, callId, toolName, e.args, TOKEN_HEADROOM_REACHED_MESSAGE);
    return;
  }
  if (callId) ctx.state.pendingCalls.set(callId, { toolName, args: e.args });
}

/** Handle one tool_execution_end event (the tool name may come from the start). */
export { observeToolEnd } from './repetitive-guard-observers.js';

/**
 * Convert streamed chars into tokens WITHOUT the per-chunk rounding.
 *
 * SA4E-445 PHẦN 11 (EE7) — THE INFLATED COUNTER:
 *   the prose + the thinking arrive in tiny chunks; `ceil(len / 4)` per chunk
 *   inflated the counter by ~1.6× (a 5-char chunk = 2 tokens instead of
 *   1.25) ⇒ the 70% brake fired way too early on a thinking model.
 *   The chars are accumulated and converted to WHOLE tokens.
 */
function addStreamChars(state: GuardState, chars: number): number {
  state.pendingTextChars += chars;
  const tokens = Math.floor(state.pendingTextChars / 4);
  state.pendingTextChars -= tokens * 4;
  return tokens;
}

/** Account the prose of the turn (the prose is the deliverable — it never brakes). */
export function observeTextDelta(ctx: GuardContext, e: Record<string, unknown>): void {
  const ame = e.assistantMessageEvent as { type?: unknown; delta?: unknown } | undefined;
  if (ame?.type !== 'text_delta' || typeof ame.delta !== 'string') return;
  // SA4E-445 P0 (§13 "budget lượt tổng hợp"): prose is the DELIVERABLE —
  // it accumulates for accounting but must never trip the headroom brake:
  // tripping here aborted final reports mid-stream. Only TOOL calls brake.
  ctx.state.usedTokens += addStreamChars(ctx.state, ame.delta.length);
}

/**
 * Account the THINKING of the turn.
 *
 * SA4E-445 PHẦN 9 — THE HEADROOM BLIND SPOT (UAT 2026-11-30, tab `4072cc67`):
 *   `usedTokens` counted the tool ARGS + the tool RESULTS + the prose, but
 *   NEVER the thinking. The live worker had 3.457 tokens of thinking that the
 *   counter never saw: the guard thought the tab was at 2.004 tokens (23% of
 *   the 8.750 usable budget) while the REAL context was at 9.602/16.384
 *   (58.6%) and the eviction was about to hit the valuable reasoning.
 *
 *   The thinking is accounted exactly like the prose (chars/4) — it must never
 *   TRIP the brake by itself (the brake fires on TOOL calls), it only has to
 *   be VISIBLE to the brake.
 */
export function observeThinkingDelta(ctx: GuardContext, e: Record<string, unknown>): void {
  const ame = e.assistantMessageEvent as { type?: unknown; delta?: unknown } | undefined;
  if (ame?.type !== 'thinking_delta' || typeof ame.delta !== 'string') return;
  ctx.state.usedTokens += addStreamChars(ctx.state, ame.delta.length);
}

/**
 * SA4E-445 S3 — start a new batch in the SAME turn. The per-batch call
 * counter resets (so batch continuation can explore further) while the
 * cumulative token usage is kept (the 70% headroom stays a turn-wide cap).
 *
 * SA4E-445 P0 (§13): after a CHECKPOINT trip (TOOL_BUDGET / TOKEN_HEADROOM)
 * the framework deliberately CONTINUES the turn (next batch or the final
 * synthesis), so the guard must RE-ARM here — staying tripped left every
 * later batch/synthesis unwatched (observe() is inert once tripped). A
 * doom-loop trip is a HARD STOP: beginBatch keeps it tripped.
 */
export function beginBatch(ctx: GuardContext): void {
  const s = ctx.state;
  if (s.tripped) {
    if (!s.batchBudgetReached) return; // doom-loop trip → hard stop stays
    s.tripped = false;
    s.tripMessage = undefined;
    s.batchBudgetReached = false;
  }
  s.totalToolCallsInTurn = 0;
  s.pendingCalls.clear();
  resetFailureStreaks(s, ctx.classTracker);
}

/** SA4E-445 JJ2 — calibrate usedTokens from message_end usage (live context, not cumulative drift). */
export { observeMessageEnd } from './repetitive-guard-observers.js';

/** The abort notice text: the trip reason when known, 'unknown' otherwise (never empty). */
function abortNoticeText(ctx: GuardContext, reason?: string): string {
  const trip = ctx.state.tripMessage?.trim();
  if (trip) return `TURN_ABORTED: ${trip}`;
  const detail = reason?.trim();
  return `TURN_ABORTED: ${detail || 'unknown reason'}`;
}

/** Emit ONE synthetic tool_result so the model + coordinator know why the turn died. */
function emitAbortNotice(ctx: GuardContext, reason?: string): void {
  try {
    ctx.hooks.onToolEvent?.({
      phase: 'end', id: `abort-${Date.now()}`, name: 'turn_abort',
      isError: true, result: abortNoticeText(ctx, reason),
    });
  } catch { /* emitting synthetic result must never break the guard */ }
}

/**
 * SA4E-445 P3 — close in-flight tool calls and emit the abort reason when the
 * turn aborts. Production caller: the guard's public `abortTurn()`, wired in
 * `turn-pump-session.ts::handlePromptAbort` (0 dangling calls, trip reason kept).
 */
export function onTurnAbort(ctx: GuardContext, reason?: string): void {
  // Close every call that was started but never finished (no tool_execution_end event).
  const closeReason = 'TURN_ABORTED: the turn was aborted before this call finished';
  for (const [callId, info] of ctx.state.pendingCalls) {
    closeCallInFlight(ctx, callId, info.toolName, info.args, closeReason);
  }
  ctx.state.pendingCalls.clear();
  emitAbortNotice(ctx, reason);
}
