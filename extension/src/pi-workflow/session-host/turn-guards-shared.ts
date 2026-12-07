/** SA4E-445 — shared turn-guard primitives without a runtime import cycle. */
import type { SessionTurnHooks } from './turn-guards.js';

/** Consecutive truncated tool failures before the guard trips. */
export const MAX_CONSECUTIVE_TRUNCATIONS = 3;
/** Per-turn total cap — bounds alternating fail/success spirals. */
export const MAX_TOTAL_TRUNCATIONS = 6;

/** Surfaces the trip as a failed tool block in the chat UI (start+end pair). */
export function notifyTrip(hooks: SessionTurnHooks, reason: string): void {
  const id = `circuit-breaker-${Date.now()}`;
  const message =
    `Turn aborted: ${reason} oversized (output-token-limit truncated) tool calls. ` +
    'The model is stuck re-issuing the same oversized request — narrow the payload or continue in a new message.';
  try {
    hooks.onToolEvent?.({ phase: 'start', id, name: 'circuit-breaker', args: { reason } });
    hooks.onToolEvent?.({ phase: 'end', id, name: 'circuit-breaker', isError: true, result: message });
  } catch { /* notification must never break the guard */ }
}
