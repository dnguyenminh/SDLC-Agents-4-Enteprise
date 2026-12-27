/**
 * CHAT-LOOP-CONT & BATCH-CONT — bounded stream-loop and batch-continuation
 * attempt loop for the session turn path.
 * Supports loop recovery, thinking budget enforcement, batch & synthesis turns.
 *
 * SA4E-445 PHẦN 11 (EE10) — the file is a FACADE:
 *   - stream-loop-turn-state.ts       (the state + the guard factory),
 *   - stream-loop-turn-callbacks.ts   (the prose/tool/thinking callbacks),
 *   - stream-loop-turn-errors.ts      (the error → outcome resolution),
 *   - stream-loop-continuation.ts     (the loop + the batch continuations).
 * The repo standard keeps every file inside 200 lines AND every function
 * inside 20 lines — the loop was 352 lines with a 269-line function.
 */
import { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import { isTrippedResult, type TripResultLike } from '../turn-trip.js';
import {
  createTimeoutRace,
  type LoopPromptTurnFn,
  type StreamLoopTurnInput,
  type StreamLoopOutcome,
} from './session-turn-types.js';
import {
  createStreamLoopState, makeGuardFactory, recordLast, type TurnGuard,
} from './stream-loop-turn-state.js';
import {
  createTurnCallbacks, type TurnMonitors, type TurnSignal,
} from './stream-loop-turn-callbacks.js';
import { resolveTurnError } from './stream-loop-turn-errors.js';
import {
  applyBatchContinuation, applyLoopContinuationAsync, MAX_COORDINATOR_THINKING_CAPS,
} from './stream-loop-continuation.js';
import { finishLoop } from './stream-loop-recovery.js';
import { injectPendingSteers } from './stream-loop-steer.js';

export type { LoopPromptTurnFn, StreamLoopTurnInput, StreamLoopOutcome };
export { checkBatchBudgetOrHeadroomTrip } from './headroom-trip-detector.js';
export { isAbortError, isContextExhaustionError } from './stream-loop-turn-errors.js';
export { MAX_COORDINATOR_THINKING_CAPS };

/** The outcome of ONE turn of the loop. */
type TurnOutcome<T extends { text?: string }> =
  | { kind: 'done'; result: StreamLoopOutcome<T> }
  | { kind: 'continue' }
  | { kind: 'break' }
  | { kind: 'timeout' };

/**
 * JJ29 — the latch that carries the last-continuation decision across turns.
 *
 * `shouldContinueLoop` decides at the END of turn N (right after the thinking
 * cap tripped) that the next turn must NOT abort on the budget — but the
 * per-turn signal dies with turn N. The loop owns ONE latch: the decision is
 * read off the signal after the turn and seeds the next turn's signal, so the
 * thinking callback of turn N+1 honours it BEFORE it can abort.
 */
interface CapLatch { abortOnCap: boolean }

/** The signal + the monitors of ONE turn (the repetition detection). */
function newTurnSignal(cap?: CapLatch): TurnSignal {
  return {
    loopKind: undefined, loopReason: undefined, capped: false,
    abortOnCap: cap?.abortOnCap, turnThinkingChars: 0, turnThinkingText: '', sawToken: false, live: true,
  };
}

/** JJ29: carry the last-continuation no-abort decision to the NEXT turn. */
function latchCapDecision(signal: TurnSignal, cap: CapLatch): void {
  if (signal.abortOnCap === false) cap.abortOnCap = false;
}

/** The repetition monitors of ONE turn. */
function newTurnMonitors(): TurnMonitors {
  return { thinking: new AssistantRepetitionMonitor(), answer: new AssistantRepetitionMonitor() };
}

/** The result of ONE prompt turn (the timeout race + the error resolution). */
async function resolveTurnResult<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: ReturnType<typeof createStreamLoopState<T>>,
  signal: TurnSignal,
  promptPromise: Promise<unknown>,
): Promise<{ kind: 'result'; res: T } | { kind: 'break'; res: T } | { kind: 'timeout' } | { kind: 'throw'; err: unknown }> {
  try {
    return { kind: 'result', res: (await createTimeoutRace(promptPromise, input.timeoutMs)) as T };
  } catch (err) {
    const outcome = resolveTurnError<T>(input, err, state, signal);
    if (outcome.kind === 'throw') return { kind: 'throw', err };
    return outcome;
  }
}

/** The DONE outcome of ONE turn (the report of the turn). */
function doneOutcome<T extends { text?: string }>(
  state: ReturnType<typeof createStreamLoopState<T>>, res: T, signal: TurnSignal,
): StreamLoopOutcome<T> {
  return {
    kind: 'done', res, sawToken: signal.sawToken, finalStreamId: state.streamId,
    continuationPrompts: state.continuationPrompts, loopKinds: state.loopKinds,
    batchCount: state.batchIndex, thinkingChars: signal.turnThinkingChars,
  };
}

/** The guard tripped with no pending continuation — the loop exits. */
function guardTripBreak<T extends { text?: string }>(
  state: ReturnType<typeof createStreamLoopState<T>>, signal: TurnSignal, res: T | undefined,
): TurnOutcome<T> | undefined {
  if (state.guard.isTripped() && !signal.loopKind) {
    recordLast(state, res, signal.sawToken, signal.turnThinkingChars);
    return { kind: 'break' };
  }
  return undefined;
}

/** What the loop does with the result of ONE turn. */
async function afterTurnResult<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: ReturnType<typeof createStreamLoopState<T>>,
  signal: TurnSignal,
  monitors: TurnMonitors,
  res: T | undefined,
  makeGuard: () => TurnGuard,
): Promise<TurnOutcome<T>> {
  // SA4E-445 V7: if the turn guard is already tripped (circuit-breaker) and
  // there is NO repetition continuation pending, NEVER continue into a new
  // loop iteration — break to recovery. A pending `loopKind` continues with a
  // FRESH guard, so it is safe.
  const guardBreak = guardTripBreak(state, signal, res);
  if (guardBreak) return guardBreak;
  if (signal.loopKind) {
    const cont = await applyLoopContinuationAsync(state, input, res, signal, monitors, makeGuard);
    return { kind: cont === 'continue' ? 'continue' : 'break' };
  }
  if (applyBatchContinuation(state, input, res, makeGuard)) return { kind: 'continue' };
  // SA4E-445 S2: a guard-tripped turn ALWAYS exits through the recovery
  // path. The old condition also required "no token streamed OR text starts
  // with ⚠️" — false for every trip that happened after prose (the warning
  // is APPENDED), which returned `done` and silently skipped recovery.
  if (isTrippedResult(res as TripResultLike | undefined)) {
    recordLast(state, res, signal.sawToken, signal.turnThinkingChars);
    return { kind: 'break' };
  }
  return { kind: 'done', result: doneOutcome(state, res as T, signal) };
}

/** Run ONE turn of the loop (the prompt + the outcome). */
async function runOneTurn<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: ReturnType<typeof createStreamLoopState<T>>,
  makeGuard: () => TurnGuard,
  cap: CapLatch,
): Promise<TurnOutcome<T>> {
  const signal = newTurnSignal(cap);
  const monitors = newTurnMonitors();
  const callbacks = createTurnCallbacks(input, state, signal, monitors);
  const promptPromise = input.promptTurn(
    state.promptText, callbacks.onToken, callbacks.onToolEvent, callbacks.onThinking, state.attemptOpts,
  );
  const resolved = await resolveTurnResult(input, state, signal, promptPromise);
  if (resolved.kind === 'timeout') return { kind: 'timeout' };
  if (resolved.kind === 'throw') throw resolved.err;
  if (resolved.kind === 'break') {
    recordLast(state, resolved.res, signal.sawToken, signal.turnThinkingChars);
    return { kind: 'break' };
  }
  const outcome = await afterTurnResult(input, state, signal, monitors, resolved.res, makeGuard);
  latchCapDecision(signal, cap);
  return outcome;
}

/** The bounded stream-loop turn (the batch + the synthesis continuations). */
export async function runStreamLoopTurn<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>
): Promise<StreamLoopOutcome<T>> {
  const makeGuard = makeGuardFactory(input);
  const state = createStreamLoopState(input, makeGuard);
  const cap: CapLatch = { abortOnCap: true };
  for (let iter = 0; ; iter++) {
    if (iter > 0) injectPendingSteers(input, state);
    const outcome = await runOneTurn(input, state, makeGuard, cap);
    if (outcome.kind === 'timeout') return { kind: 'timeout', interruptedStreamId: state.streamId };
    if (outcome.kind === 'done') return outcome.result;
    if (outcome.kind === 'break') break;
  }
  return finishLoop(input, state);
}
