/**
 * SA4E-445 — the OPTIONAL thinking-level seam of the SDK session.
 *
 * `AgentSession.setThinkingLevel(level)` + the `thinkingLevel` getter exist in
 * the SDK, but they are OPTIONAL: a provider without them must NOT break the
 * turn (fail-open).
 *
 * TWO contracts live here:
 *   KK1   — the FORCED report-only turn (`lockAllTools: true`) writes the
 *           report and NOTHING else ⇒ the reasoning must be OFF. LIVE
 *           EVIDENCE (UAT `da53d44b`): the forced turn kept `thinkingLevel:
 *           'medium'` + `abortOnCap: false` ⇒ 6/13 workers burned the whole
 *           4.096 output-token budget on `<think>` ⇒ no report at all;
 *   vòng 4 — `disableThinking: true` turns the reasoning OFF for ONE turn
 *           WITHOUT locking the tools (the coordinator's final continuation:
 *           the live run `preuat-qwen16k` burned 8.811 reasoning chars ⇒
 *           `stop=length` with 0 visible text).
 *
 * The level is ALWAYS restored in the `finally` of the turn (even when the
 * turn throws) — the session must NEVER stay stuck at 'off'.
 */
import { DEFAULT_THINKING_LEVEL } from '../../pi-agent/thinking-level-mapper.js';
import type { TurnState } from './turn-executor-state.js';

/** The OPTIONAL thinking-level seam of the SDK session. */
export interface ThinkingLevelSession {
  setThinkingLevel?: (level: string, options?: unknown) => void | Promise<void>;
  thinkingLevel?: string;
}

/** The result of switching the reasoning off. */
export interface ThinkingOffState {
  /** TRUE only when the level was ACTUALLY switched off. */
  changed: boolean;
  /** The level BEFORE the switch (undefined when the provider has no getter). */
  previous?: string;
}

/**
 * Turn the thinking OFF for one turn.
 *
 * @returns `changed` = TRUE only when the level was ACTUALLY switched off.
 */
export async function disableThinking(state: TurnState): Promise<ThinkingOffState> {
  const session = state.session as ThinkingLevelSession | undefined;
  if (typeof session?.setThinkingLevel !== 'function') return { changed: false };
  const previous = typeof session.thinkingLevel === 'string' ? session.thinkingLevel : undefined;
  try { await Promise.resolve(session.setThinkingLevel('off')); } catch { return { changed: false }; }
  return { changed: true, previous };
}

/**
 * Restore the thinking level (fail-open, never throws).
 *
 * No getter ⇒ the previous level is UNKNOWN ⇒ restore the repo default: the
 * session must NEVER stay stuck at 'off' for the turns that follow.
 */
export async function restoreThinking(state: TurnState, off: ThinkingOffState): Promise<void> {
  if (!off.changed) return;
  const session = state.session as ThinkingLevelSession | undefined;
  try { await Promise.resolve(session?.setThinkingLevel?.(off.previous ?? DEFAULT_THINKING_LEVEL)); } catch { /* fail-open */ }
}
