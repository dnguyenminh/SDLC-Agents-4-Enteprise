/**
 * SA4E-454 1D-2 — the (re)try argument builder of the session-first turn path.
 * Split out of adapter-session-turns.ts (repo standard: ≤200 lines/file,
 * ≤20 logical lines/function).
 */
import type { SessionTurnArgs, SessionTurnRetry } from './adapter-session-turn-types.js';

/** The leading fields of SessionTurnArgs (everything except the retry extras). */
export interface SessionTurnBase {
  state: SessionTurnArgs['state'];
  chatInput: string;
  ticketKey: string;
  role: string;
  timeoutMs: number;
  turnStreamId: string;
  originTabId: string;
}

/**
 * Build the SessionTurnArgs of a (re)try: the REAL abort signal of the running
 * turn (the same AbortController cancel() aborts — never a fresh one per
 * retry) plus the session-scoped model override + the next fallback index.
 */
export function buildRetryArgs(
  base: SessionTurnBase, isRetry: boolean, retry: SessionTurnRetry | undefined, abortSignal: AbortSignal | undefined,
): SessionTurnArgs {
  return {
    ...base,
    isRetry,
    abortSignal,
    ...(retry?.overrideModelId ? { overrideModelId: retry.overrideModelId } : {}),
    ...(retry?.fallbackIndex !== undefined ? { fallbackIndex: retry.fallbackIndex } : {}),
    // SA4E-454 dot 8.4.1 Muc 5: the preserved delegation summary of the retry.
    ...(retry?.autoDelegation ? { preservedAutoDelegation: retry.autoDelegation } : {}),
  };
}
