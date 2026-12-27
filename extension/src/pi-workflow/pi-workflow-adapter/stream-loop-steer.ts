/**
 * SA4E-482 — Safe-boundary mid-turn steer injection helper (SEC-01).
 * Extracted from session-turn-stream-loop.ts to keep every file ≤ 200 lines.
 */
import type { StreamLoopTurnInput } from './session-turn-types.js';

/** SEC-01: neutralize closing </mid_turn_steer> tags inside untrusted steer text. */
export function escapeSteerClosingTag(value: string): string {
  return value.replace(/<\/\s*mid_turn_steer\s*>/gi, '<\\/mid_turn_steer>');
}

/** Inject drained pending steers synchronously between loop iterations. */
export function injectPendingSteers<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: { promptText: string; attemptOpts?: unknown },
): void {
  const drained = input.drainPendingSteers?.();
  if (!drained) return;
  try {
    const safe = escapeSteerClosingTag(drained.text);
    state.promptText = `${state.promptText}\n\n<mid_turn_steer>\n${safe}\n</mid_turn_steer>`;
    if (drained.images && drained.images.length > 0) {
      const prev = (state.attemptOpts as Record<string, unknown> | undefined) ?? {};
      const existing = Array.isArray(prev.images) ? prev.images : [];
      state.attemptOpts = { ...prev, images: [...existing, ...drained.images] };
    }
    drained.onInjected();
  } catch (err) {
    drained.onFailed((err as Error)?.message ?? 'steer injection failed');
  }
}
