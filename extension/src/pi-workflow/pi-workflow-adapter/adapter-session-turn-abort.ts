/**
 * Cancel checkpoints of ONE session turn.
 *
 * LIVE EVIDENCE (session `13-39-59-386Z`, 2026-12-23): the user pressed Stop
 * while the StrategyDecider was running. `cancel()` called `abortSessionHost`,
 * but no host prompt existed yet ⇒ a no-op. The decider "failed open to
 * direct" and the turn went on to create the host and prompt it — a zombie run
 * that kept calling tools for 20 minutes and streamed into the NEXT tab.
 *
 * These helpers stop the turn at every point after which work would start,
 * and keep aborting the host if the signal fires while the loop runs.
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import { debugLog } from '../../debug-logger';
import type { SessionTurnArgs, SessionTurnCtx, TurnState } from './adapter-session-turn-types.js';

/** True when the user already cancelled this turn. */
export function isTurnAborted(args: SessionTurnArgs): boolean {
  return args.abortSignal?.aborted === true;
}

/**
 * Settle a cancelled turn: close the engine step and stop the working bar.
 * Returns true — the turn is CLAIMED, so the legacy engine path never runs.
 * @param where checkpoint name, for the debug log
 */
export async function settleCancelledTurn(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, where: string): Promise<boolean> {
  debugLog(`[SessionTurn] turn cancelled before ${where} — no prompt is sent (tab ${args.originTabId})`);
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', 'PI_TURN_CANCELLED');
  ctx.onEvent({ type: 'chat:workingStatus', working: false, tabId: args.originTabId } as ChatExtToWebviewMessage);
  return true;
}

/**
 * Abort the tab's session host when the turn signal fires during the loop.
 * @returns the disposer that removes the listener (call it in `finally`)
 */
export function bindHostAbort(ctx: SessionTurnCtx, args: SessionTurnArgs): () => void {
  const signal = args.abortSignal;
  if (!signal) return () => {};
  const onAbort = (): void => {
    void import('../session-host/registry.js')
      .then((m) => m.abortSessionHost(ctx.workspaceRoot, args.originTabId))
      .catch((err) => debugLog(`[SessionTurn] host abort failed: ${(err as Error).message}`));
  };
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}
