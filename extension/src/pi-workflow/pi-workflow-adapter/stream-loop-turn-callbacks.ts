/**
 * SA4E-445 PHẦN 11 (EE10) — the CALLBACKS of ONE prompt turn.
 *
 * (Split out of session-turn-stream-loop.ts — one concern per file.)
 *
 * The three callbacks are the only place where the streamed surface of ONE
 * turn is observed: the prose tokens, the tool events and the thinking
 * tokens. They carry the repetition monitors, the per-turn thinking counter
 * and the "the turn is dead" flag.
 */
import { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import { isSyntheticGuardEvent } from '../turn-trip.js';
import { isThinkingBudgetExceeded, type LoopReason } from './thinking-budget-cap.js';
import { debugLog } from '../../debug-logger.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';
import type { StreamLoopTurnInput } from './session-turn-types.js';
import type { StreamLoopState } from './stream-loop-turn-state.js';

/** The per-turn signal the callbacks write (the loop reads it). */
export interface TurnSignal {
  /** The kind of loop the turn hit (the repetition / the thinking budget). */
  loopKind?: StreamLoopKind;
  /** Why the turn hit the loop. */
  loopReason?: LoopReason;
  /**
   * JJ29: the thinking budget was crossed THIS turn.
   *
   * It stays true even when the turn is NOT aborted — the cap trip is
   * counted either way ("capped: true" is never lost).
   */
  capped?: boolean;
  /**
   * JJ29: `false` = do NOT abort when the thinking budget is exceeded.
   *
   * The coordinator's LAST continuation must still write its report — an
   * abort ALWAYS ends the turn with `textLen = 0` (the worker's forced turn
   * learned this in `II2` L2). Seeded from the loop's cap latch, which
   * `shouldContinueLoop` writes at the END of the PREVIOUS turn, so the
   * flag is always in place before this callback can abort.
   */
  abortOnCap?: boolean;
  /** The thinking chars of THIS turn. */
  turnThinkingChars: number;
  /**
   * SA4E-445 — the FULL thinking text of THIS turn (pre-cut), accumulated for
   * the Temp-KB offload at the cap. Tail-capped at 100K chars for memory
   * safety; the repetition monitor alone only keeps a 20K sliding window.
   */
  turnThinkingText: string;
  /** Did the turn stream a prose token? */
  sawToken: boolean;
  /** Is the turn still alive (a trip aborts it)? */
  live: boolean;
}

/** The repetition monitors of ONE turn. */
export interface TurnMonitors {
  thinking: AssistantRepetitionMonitor;
  answer: AssistantRepetitionMonitor;
}

/** The callbacks of ONE prompt turn. */
export interface TurnCallbacks {
  onToken: (token: string) => void;
  onToolEvent: (event: unknown) => void;
  onThinking: (token: string) => void;
}

/** The prose-token callback (the answer + the repetition monitor). */
function tokenCallback<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, signal: TurnSignal, monitors: TurnMonitors,
): (token: string) => void {
  return (token: string) => {
    if (!signal.live) return;
    signal.sawToken = true;
    signal.turnThinkingChars = 0;
    state.continuesLeft = Math.max(0, Math.floor(input.maxContinues));
    input.streamHandler.emitToken(state.nodeId, token, state.streamId);
    if (!signal.loopKind && monitors.answer.push(token)) {
      signal.loopKind = 'answer';
      signal.loopReason = 'repetition';
      signal.live = false;
      input.abortActiveSession();
    }
  };
}

/** The tool-event callback (the tool-call counter). */
function toolEventCallback<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, signal: TurnSignal,
): (event: unknown) => void {
  return (event: unknown) => {
    // SA4E-445: synthetic guard events (the doom-loop `circuit-breaker`
    // AND the neutral `context-checkpoint`) are NOT real tool calls.
    if (!signal.live || isSyntheticGuardEvent((event as { name?: string }).name)) return;
    state.totalToolCalls++;
    signal.turnThinkingChars = 0;
    state.continuesLeft = Math.max(0, Math.floor(input.maxContinues));
    input.onToolEvent(event);
  };
}

/**
 * JJ29 — the thinking-budget trip of ONE turn.
 *
 * The abort is the DEFAULT (the monologue must not eat the output budget),
 * but `abortOnCap === false` suppresses it: the coordinator's LAST
 * continuation is allowed to exceed the budget so the model can still emit
 * its report (`textLen > 0`). The cap is COUNTED either way (`capped`).
 */
function thinkingCapTrip<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, signal: TurnSignal,
): void {
  if (signal.capped) return;
  signal.capped = true;
  if (signal.abortOnCap === false) {
    debugLog(`[StreamLoop] JJ29 capped: true — thinking cap crossed at ${signal.turnThinkingChars} chars; abort suppressed (abortOnCap=false)`);
    return;
  }
  signal.loopKind = 'thinking';
  signal.loopReason = 'thinking_budget_exceeded';
  signal.live = false;
  input.abortActiveSession();
}

/** Hard cap of the per-turn thinking text kept for the Temp-KB offload. */
const MAX_TURN_THINKING_TEXT_CHARS = 100_000;

/** The thinking-token callback (the thinking budget + the repetition monitor). */
function thinkingCallback<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, signal: TurnSignal, monitors: TurnMonitors,
): (token: string) => void {
  return (token: string) => {
    if (!signal.live) return;
    signal.turnThinkingChars += token.length;
    // SA4E-445: accumulate the FULL turn thinking (tail-capped) for the
    // Temp-KB offload — the repetition monitor alone keeps only a 20K window.
    signal.turnThinkingText = (signal.turnThinkingText + token).slice(-MAX_TURN_THINKING_TEXT_CHARS);
    input.streamHandler.emitThinking(state.nodeId, token, state.streamId);
    if (signal.loopKind) return;
    if (monitors.thinking.push(token)) {
      signal.loopKind = 'thinking';
      signal.loopReason = 'repetition';
      signal.live = false;
      input.abortActiveSession();
      return;
    }
    if (isThinkingBudgetExceeded(signal.turnThinkingChars, input)) thinkingCapTrip(input, signal);
  };
}

/** The callbacks of ONE prompt turn (the signal travels with them). */
export function createTurnCallbacks<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, signal: TurnSignal, monitors: TurnMonitors,
): TurnCallbacks {
  return {
    onToken: tokenCallback(input, state, signal, monitors),
    onToolEvent: toolEventCallback(input, state, signal),
    onThinking: thinkingCallback(input, state, signal, monitors),
  };
}
