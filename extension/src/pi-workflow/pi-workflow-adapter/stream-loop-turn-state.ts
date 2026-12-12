/**
 * SA4E-445 PHẦN 11 (EE10) — the STATE of ONE bounded stream-loop turn.
 *
 * (Split out of session-turn-stream-loop.ts — the repo standard keeps every
 * file inside 200 lines AND every function inside 20 lines; the coordinator
 * loop was 352 lines with a 269-line function.)
 *
 * The state is the ONLY mutable thing of the loop: the prompt, the stream id,
 * the batch/continuation counters and the guard that carries the doom-loop +
 * headroom brake across the whole turn.
 */
import { normalizeBatchContinuationMax, type StreamLoopKind } from '../stream-loop-continuation.js';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import type { LoopReason } from './thinking-budget-cap.js';
import type { StreamLoopTurnInput } from './session-turn-types.js';

/** The repetitive guard of ONE turn (the doom-loop + the headroom brake). */
export type TurnGuard = ReturnType<typeof createRepetitiveToolCallGuard>;

/** The mutable state of ONE stream-loop turn. */
export interface StreamLoopState<T extends { text?: string }> {
  nodeId: string;
  turnStart: number;
  maxBatches: number;
  promptText: string;
  streamId: string;
  attemptOpts: unknown;
  continuesLeft: number;
  batchIndex: number;
  hasSynthesized: boolean;
  totalToolCalls: number;
  continuationPrompts: string[];
  loopKinds: StreamLoopKind[];
  lastRes?: T;
  lastSawToken: boolean;
  lastThinkingChars: number;
  lastLoopReason?: LoopReason;
  totalThinkingCapTrips: number;
  guard: TurnGuard;
}

/**
 * The guard factory of ONE turn.
 *
 * SA4E-445 S3 — ONE guard per stream-loop turn (i.e. per user turn), reused
 * across every batch/loop continuation prompt. The old code let the host
 * re-create the guard on each prompt, so the token estimate reset every
 * batch and the effective budget grew 25+25+25… without bound.
 */
export function makeGuardFactory<T>(input: StreamLoopTurnInput<T>): () => TurnGuard {
  return () => createRepetitiveToolCallGuard(
    { abort: () => input.abortActiveSession() },
    { onToolEvent: (e) => input.onToolEvent(e as never) },
    {
      budget: typeof input.nCtx === 'number' && input.nCtx > 0 ? { nCtx: input.nCtx } : undefined,
      sessionId: input.sessionId,
      workspaceRoot: input.workspaceRoot,
    }
  );
}

/**
 * The attempt options of ONE prompt turn (the guard travels with them).
 *
 * SA4E-445: `fresh` creates a NEW guard for a continuation attempt — a guard
 * tripped by the previous batch must NOT be reused, or turn-pump.ts:95
 * swallows every event of the continuation (the V7 "no output" bug).
 */
export function withGuard<T extends { text?: string }>(
  state: StreamLoopState<T>, base: unknown, makeGuard: () => TurnGuard, fresh = false,
): unknown {
  const guard = fresh ? makeGuard() : state.guard;
  state.guard = guard;
  return {
    ...(base && typeof base === 'object' ? (base as Record<string, unknown>) : {}),
    repetitiveGuard: guard,
  };
}

/** The initial state of ONE stream-loop turn. */
export function createStreamLoopState<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, makeGuard: () => TurnGuard,
): StreamLoopState<T> {
  const state: StreamLoopState<T> = {
    nodeId: input.nodeId ?? 'pi',
    turnStart: Date.now(),
    maxBatches: normalizeBatchContinuationMax(input.maxBatchBudgetContinues),
    promptText: input.initialPrompt,
    streamId: input.firstStreamId,
    attemptOpts: undefined,
    continuesLeft: Math.max(0, Math.floor(input.maxContinues)),
    batchIndex: 0,
    hasSynthesized: false,
    totalToolCalls: 0,
    continuationPrompts: [],
    loopKinds: [],
    lastSawToken: false,
    lastThinkingChars: 0,
    totalThinkingCapTrips: 0,
    guard: makeGuard(),
  };
  state.attemptOpts = withGuard(state, input.firstAttemptOpts, makeGuard);
  return state;
}

/** Remember the last turn result (the recovery path needs it). */
export function recordLast<T extends { text?: string }>(
  state: StreamLoopState<T>, res: T | undefined, sawToken: boolean, thinkingChars: number,
): void {
  state.lastRes = res;
  state.lastSawToken = sawToken;
  state.lastThinkingChars = thinkingChars;
}
