/**
 * SA4E-445 PHẦN 11 (EE10) — the CONTINUATIONS of ONE stream-loop turn.
 *
 * (Split out of session-turn-stream-loop.ts — one concern per file.)
 *
 * Two continuations exist: the LOOP continuation (the turn hit a repetition
 * or the thinking budget) and the BATCH continuation (the turn hit the tool
 * budget and a fresh batch is free). Both carry the guard forward.
 *
 * `shouldContinueLoop` is delegated to `stream-loop-should-continue.ts`.
 */
import { tryAdvanceBatchOrSynthesis } from './batch-continuation-bridge.js';
import { thinkingContinuationCtx } from './thinking-continuation-ctx.js';
import { handleLoopContinuation, type ThinkingCapKbContext, type ThinkingContinuationCtx } from './thinking-budget-cap.js';
import { handleThinkingCapContinuationAsync } from './thinking-cap-llm-compact.js';
import type { StreamLoopTurnInput } from './session-turn-types.js';
import type { StreamLoopState, TurnGuard } from './stream-loop-turn-state.js';
import { recordLast, withGuard } from './stream-loop-turn-state.js';
import type { TurnMonitors, TurnSignal } from './stream-loop-turn-callbacks.js';
import { shouldContinueLoop, MAX_COORDINATOR_THINKING_CAPS } from './stream-loop-should-continue.js';

/** The Temp-KB offload context of the thinking-cap continuation (fail-open). */
function thinkingCapKbContext<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, signal: TurnSignal,
): ThinkingCapKbContext {
  return {
    sessionId: input.sessionId,
    workspaceRoot: input.workspaceRoot,
    turnIndex: state.batchIndex,
    fullThinking: signal.turnThinkingText,
  };
}

/** Re-export for other modules. */
export { shouldContinueLoop, MAX_COORDINATOR_THINKING_CAPS };

/**
 * The attempt options of the LOOP continuation.
 *
 * SA4E-445 vòng 4 — the coordinator's FINAL continuation (the thinking-cap
 * trip that granted `abortOnCap = false`, see
 * `stream-loop-should-continue.ts`) must NOT think any more.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k`, 2026-12-06, `qwen-text` 16K): that
 * continuation kept `thinkingLevel: 'medium'` ⇒ the model burned **8.811**
 * REASONING chars and died `stop=length` with **0 visible text** ⇒ the
 * coordinator produced NO synthesis (the user only got the deterministic
 * fallback report). With the reasoning OFF the model writes the report
 * directly.
 *
 * SA4E-445 vòng 6 (P0-2) — THE REASONING IS OFF FROM THE FIRST CAP.
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`, coordinator `0a8fb22d`): the
 * coordinator burned its monologue on the FIRST thinking cap (the cap trip
 * #1 kept the reasoning ON) ⇒ the model never got to the report. The
 * reasoning is therefore OFF from the thinking-cap #1 of the COORDINATOR.
 *
 * The flag does NOT lock the tools: the coordinator keeps `worker_findings_recall`.
 * A WORKER is NEVER affected (it never had the flag).
 */
export function loopContinuationOpts(
  ctx: ThinkingContinuationCtx, signal: TurnSignal,
): { disableThinking?: boolean } {
  if (ctx.isCoordinator !== true) return {};
  if (signal.abortOnCap === false || signal.loopReason === 'thinking_budget_exceeded') {
    return { disableThinking: true };
  }
  return {};
}

/** Apply the LOOP continuation (the next prompt of the same turn). */
function applyLoop<T extends { text?: string }>(
  state: StreamLoopState<T>, input: StreamLoopTurnInput<T>, res: T | undefined, signal: TurnSignal,
  monitors: TurnMonitors, makeGuard: () => TurnGuard,
): 'continue' | 'break' {
  recordLast(state, res, signal.sawToken, signal.turnThinkingChars);
  state.lastLoopReason = signal.loopReason;
  state.loopKinds.push(signal.loopKind!);
  const ctx = thinkingContinuationCtx(input);
  if (!shouldContinueLoop(state, signal, ctx)) return 'break';
  const cont = handleLoopContinuation(
    signal.loopKind!, signal.loopReason, monitors, input.streamHandler,
    state.nodeId, state.turnStart, state.streamId, input.originalTask, ctx, input.nCtx,
    thinkingCapKbContext(input, state, signal),
  );
  state.promptText = cont.promptText;
  state.continuationPrompts.push(state.promptText);
  state.attemptOpts = withGuard(state, loopContinuationOpts(ctx, signal), makeGuard, true);
  state.streamId = cont.nextStreamId;
  return 'continue';
}

/**
 * The attempt options a BATCH continuation inherits.
 *
 * SA4E-445 Vòng 6.1 (B2): the reasoning was turned OFF by the thinking-cap
 * trip of the coordinator (`loopContinuationOpts`); the batch continuation
 * rebuilt the options from scratch and DROPPED the flag ⇒ the model burned
 * the output budget on the monologue again. The flag travels with the turn.
 */
function batchContinuationOpts<T extends { text?: string }>(
  state: StreamLoopState<T>,
): { disableThinking?: boolean } {
  const prev = state.attemptOpts as { disableThinking?: boolean } | undefined;
  return prev?.disableThinking === true ? { disableThinking: true } : {};
}

/** Apply the BATCH continuation (a fresh tool batch is free). */
function applyBatch<T extends { text?: string }>(
  state: StreamLoopState<T>, input: StreamLoopTurnInput<T>, res: T | undefined, makeGuard: () => TurnGuard,
): boolean {
  const batchStep = tryAdvanceBatchOrSynthesis(
    res,
    {
      batchIndex: state.batchIndex, maxBatches: state.maxBatches, hasSynthesized: state.hasSynthesized,
      sessionId: input.sessionId, workspaceRoot: input.workspaceRoot, originalTask: input.originalTask,
    },
    input.streamHandler, state.nodeId, state.turnStart, state.streamId,
  );
  if (!batchStep) return false;
  state.batchIndex = batchStep.batchIndex;
  state.hasSynthesized = batchStep.hasSynthesized;
  state.promptText = batchStep.promptText;
  state.continuationPrompts.push(batchStep.promptText);
  // SA4E-445: batch continuations REUSE the guard (doom accumulates across
  // batches); the isTripped check of the caller already breaks a doom trip.
  // SA4E-445 Vòng 6.1 (B2): the reasoning-off flag travels with the turn.
  state.attemptOpts = withGuard(state, batchContinuationOpts(state), makeGuard);
  state.streamId = batchStep.nextStreamId;
  return true;
}

/** Apply the LOOP continuation (async path compacts capped thinking via LLM when available). */
export async function applyLoopContinuationAsync<T extends { text?: string }>(
  state: StreamLoopState<T>, input: StreamLoopTurnInput<T>, res: T | undefined, signal: TurnSignal,
  monitors: TurnMonitors, makeGuard: () => TurnGuard,
): Promise<'continue' | 'break'> {
  if (signal.loopReason !== 'thinking_budget_exceeded' || !input.compactionLlm) {
    return applyLoop(state, input, res, signal, monitors, makeGuard);
  }
  recordLast(state, res, signal.sawToken, signal.turnThinkingChars);
  state.lastLoopReason = signal.loopReason;
  state.loopKinds.push(signal.loopKind!);
  const ctx = thinkingContinuationCtx(input);
  if (!shouldContinueLoop(state, signal, ctx)) return 'break';
  const cont = await handleThinkingCapContinuationAsync({
    llm: input.compactionLlm, loopKind: signal.loopKind!, loopReason: signal.loopReason, monitors,
    streamHandler: input.streamHandler, nodeId: state.nodeId, turnStart: state.turnStart,
    streamId: state.streamId, originalTask: input.originalTask, ctx, nCtx: input.nCtx,
    kb: thinkingCapKbContext(input, state, signal),
  });
  state.promptText = cont.promptText;
  state.continuationPrompts.push(state.promptText);
  state.attemptOpts = withGuard(state, loopContinuationOpts(ctx, signal), makeGuard, true);
  state.streamId = cont.nextStreamId;
  return 'continue';
}

/** Apply the LOOP continuation of ONE turn (the next prompt or the exit). */
export function applyLoopContinuation<T extends { text?: string }>(
  state: StreamLoopState<T>, input: StreamLoopTurnInput<T>, res: T | undefined, signal: TurnSignal,
  monitors: TurnMonitors, makeGuard: () => TurnGuard,
): 'continue' | 'break' {
  return applyLoop(state, input, res, signal, monitors, makeGuard);
}

/** Apply the BATCH continuation of ONE turn (true when a new batch started). */
export function applyBatchContinuation<T extends { text?: string }>(
  state: StreamLoopState<T>, input: StreamLoopTurnInput<T>, res: T | undefined, makeGuard: () => TurnGuard,
): boolean {
  return applyBatch(state, input, res, makeGuard);
}