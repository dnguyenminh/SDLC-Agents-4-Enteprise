/**
 * SA4E-454 dot 8.5 Muc 3 — the PER-STEP thinking budget (split out of
 * worker-thinking-fallback.ts — one concern per file).
 *
 * LIVE EVIDENCE (`dfbfb54d`, Verifier #1 `01a27e79`): the exploration cap
 * counter ACCUMULATED across tool calls (184 + 7.009 + 2.939 = 10.132c) and
 * cut the turn at 37% context — 9/11 workers died the same way. The cap is
 * PER ASSISTANT STEP: a tool-call boundary resets it.
 */

/** The exploration sink WITH the per-step reset hook. */
export interface WorkerThinkingSink {
  (delta: string): void;
  resetStep?: () => void;
}

/**
 * Forward tool events AND reset the per-step thinking counter at every
 * tool-call boundary (a new assistant step owns a FRESH budget). No-op when
 * the sink has no `resetStep` (the 16K legacy contract stays byte-exact).
 */
export function toolEventWithStepReset<T>(
  sink: WorkerThinkingSink | undefined,
  onToolEvent?: (e: T) => void,
): ((e: T) => void) | undefined {
  if (!sink?.resetStep || !onToolEvent) return onToolEvent;
  const reset = sink.resetStep;
  return (e: T) => {
    try { if ((e as { phase?: string }).phase === 'start') reset(); } catch { /* never break the stream */ }
    onToolEvent(e);
  };
}