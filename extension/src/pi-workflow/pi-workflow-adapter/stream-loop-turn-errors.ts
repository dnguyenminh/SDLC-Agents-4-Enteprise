/**
 * SA4E-445 PHẦN 11 (EE10) — the ERROR resolution of ONE prompt turn.
 *
 * (Split out of session-turn-stream-loop.ts — one concern per file.)
 *
 * A failed turn is NOT an error: the loop turns it into a deterministic
 * outcome (a timeout, a headroom trip, a circuit breaker, a loop
 * continuation) so the coordinator always answers with a report.
 */
import { checkBatchBudgetOrHeadroomTrip } from './headroom-trip-detector.js';
import { hasSubstantiveTurnWork } from './interrupted-turn-summary.js';
import type { StreamLoopTurnInput } from './session-turn-types.js';
import type { StreamLoopState } from './stream-loop-turn-state.js';
import type { TurnSignal } from './stream-loop-turn-callbacks.js';

/** The outcome of ONE failed turn. */
export type TurnErrorOutcome<T> =
  | { kind: 'timeout' }
  | { kind: 'result'; res: T }
  | { kind: 'break'; res: T }
  | { kind: 'throw' };

/** True when the error is an abort (the trip aborted the turn). */
export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') return true;
  const e = err as { name?: unknown; message?: unknown; code?: unknown };
  return (
    e.name === 'AbortError' ||
    e.code === 'ABORT_ERR' ||
    (typeof e.message === 'string' && /abort/i.test(e.message))
  );
}

/** True when the error is a context exhaustion (the window is gone). */
export function isContextExhaustionError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    /exceed_context_size/i.test(msg) ||
    /context_window_exceeded/i.test(msg) ||
    /maximum context length/i.test(msg) ||
    /prompt is too long/i.test(msg) ||
    /context length/i.test(msg) ||
    /token limit/i.test(msg)
  );
}

/** The message of an unknown error (never throws on a non-Error value). */
function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  const m = (err as { message?: unknown } | null | undefined)?.message;
  return typeof m === 'string' ? m : String(err ?? '');
}

/** The headroom trip result (the brake fired on the context budget). */
function headroomRes<T>(message?: string, reason?: string): T {
  return {
    text: `⚠️ ${message ?? 'TOKEN_HEADROOM_REACHED'}`,
    stopReason: 'batch-budget-reached',
    tripped: true,
    tripReason: reason ?? 'TOKEN_HEADROOM_REACHED',
  } as unknown as T;
}

/** The circuit-breaker result (the turn died with real work behind it). */
function circuitBreakerRes<T>(err: unknown, fallbackText: string): T {
  return {
    text: errorMessage(err) || fallbackText,
    stopReason: 'circuit-breaker',
    tripped: true,
    tripReason: 'CIRCUIT_BREAKER',
  } as unknown as T;
}

/** The outcome of an ABORTED turn (the trip or the loop aborted it). */
function abortOutcome<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, err: unknown, state: StreamLoopState<T>, signal: TurnSignal,
): TurnErrorOutcome<T> {
  if (signal.loopKind) {
    return { kind: 'result', res: { text: '', stopReason: 'loop-continuation' } as unknown as T };
  }
  const tripInfo = checkBatchBudgetOrHeadroomTrip(input.sessionId, input.workspaceRoot, err);
  if (tripInfo.tripped) {
    return { kind: 'result', res: headroomRes<T>(tripInfo.message, tripInfo.reason) };
  }
  if (hasSubstantiveTurnWork(state.totalToolCalls, state.batchIndex, input.sessionId, input.workspaceRoot)) {
    return { kind: 'result', res: circuitBreakerRes<T>(err, 'Turn aborted') };
  }
  return { kind: 'throw' };
}

/** The outcome of ONE failed turn (never throws — the caller decides). */
export function resolveTurnError<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, err: unknown, state: StreamLoopState<T>, signal: TurnSignal,
): TurnErrorOutcome<T> {
  // SA4E-445 PHẦN 12 (FF6) — a NON-ERROR value:
  //   `(err as Error).message.startsWith(...)` threw a TypeError when the
  //   provider rejected with a string (or any non-Error), so the turn died
  //   with an exception instead of the deterministic outcome.
  if (errorMessage(err).startsWith('PI_SESSION_TIMEOUT')) return { kind: 'timeout' };
  if (isAbortError(err)) return abortOutcome(input, err, state, signal);
  const exhausted = state.hasSynthesized || isContextExhaustionError(err);
  if (exhausted && hasSubstantiveTurnWork(state.totalToolCalls, state.batchIndex, input.sessionId, input.workspaceRoot)) {
    return { kind: 'break', res: circuitBreakerRes<T>(err, 'Context exhausted during synthesis') };
  }
  return { kind: 'throw' };
}
