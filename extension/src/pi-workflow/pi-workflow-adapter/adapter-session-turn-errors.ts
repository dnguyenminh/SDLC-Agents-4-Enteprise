/**
 * SA4E-445 — the ERROR paths of ONE session turn.
 *
 * A context overflow is auto-compacted + retried ONCE (the real n_ctx is
 * learned from the provider error). A context-budget rejection or a session
 * prompt error CLAIMS the turn (the actionable chat:error is the only
 * output — the legacy engine is never invoked with the oversized prompt).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import { isBudgetExceededError } from '../../pi-agent/budget-gate.js';
import { isSessionPromptError, type SessionPromptError } from '../session-host/prompt-error.js';
import { debugLog } from '../../debug-logger';
import { evictSessionHost } from '../session-host/registry.js';
import { parseExceedContextWindow } from '../pi-adapter-context-probe.js';
import { getProviderContext, learnNCtx } from '../peer/session-gateway-state.js';
import type { SessionTurnArgs, SessionTurnCtx, TurnState } from './adapter-session-turn-types.js';

/** Is the error a context overflow (the turn can be auto-compacted + retried)? */
export function isContextOverflowError(errMessage: string): boolean {
  return (
    errMessage.includes('exceed_context_size_error') ||
    errMessage.includes('exceeds the available context size') ||
    ((errMessage.includes('400') || errMessage.includes('status code 400')) &&
      (errMessage.includes('context_length') ||
        errMessage.includes('context size') ||
        errMessage.includes('context window') ||
        errMessage.includes('maximum context length')))
  );
}

/**
 * Recover from a context overflow (detect the window + evict the host).
 *
 * SA4E-445 live `9b9af7b5` (P0): the user tab learned the REAL window
 * (`n_ctx: 16384`) but only stored it in its own probe state ⇒ the provider
 * context stayed pinned to the stale value (first-winner) ⇒ EVERY worker
 * spawned afterwards was built with a window that does not exist. The learned
 * value is now FEED to the session gateway ⇒ the next worker boots with the
 * real window (no 69 KB prompt, no turn-0 400).
 */
async function recoverFromContextOverflow(ctx: SessionTurnCtx, args: SessionTurnArgs, errMessage: string): Promise<void> {
  const parsedNCtx = parseExceedContextWindow(errMessage) ?? 16384;
  ctx.contextProbeState.detectedWindow = parsedNCtx;
  ctx.contextProbeState.probeDone = true;
  try { ctx.onContextWindowDetected?.(parsedNCtx); } catch { /* non-fatal */ }
  const provider = getProviderContext();
  const learned = learnNCtx(provider?.providerId, provider?.configuredModelId, errMessage);
  evictSessionHost(ctx.workspaceRoot, args.originTabId);
  debugLog(`[ContextOverflowRecovery] Auto-compacted and retried turn with nCtx = ${parsedNCtx} (learned=${learned ?? 'n/a'})`);
  console.log(`[ContextOverflowRecovery] Auto-compacted and retried turn with nCtx = ${parsedNCtx}`);
}

/** Report the context-budget rejection (the turn is claimed — no legacy call). */
function emitBudgetError(ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number, err: unknown): boolean {
  ctx.streamHandler.setOriginTabId(args.originTabId);
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, args.turnStreamId);
  ctx.onEvent({
    type: 'chat:error',
    code: 'PI_CONTEXT_BUDGET_EXCEEDED',
    message: (err as Error).message,
    retryable: false,
    originTabId: args.originTabId,
  } as ChatExtToWebviewMessage);
  return true;
}

/** Report the session prompt error (retryable). */
function emitPromptError(ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number, err: SessionPromptError): boolean {
  ctx.streamHandler.setOriginTabId(args.originTabId);
  ctx.onEvent({
    type: 'chat:error',
    code: err.code,
    message: err.message,
    retryable: true,
    originTabId: args.originTabId,
  } as ChatExtToWebviewMessage);
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, args.turnStreamId);
  return true;
}

/** Handle a failed turn (the context-overflow retry + the actionable errors). */
export async function handleTurnError(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, err: unknown): Promise<boolean> {
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', (err as Error)?.message);
  const errMessage = (err as Error)?.message || String(err);
  if (isContextOverflowError(errMessage) && !args.isRetry) {
    await recoverFromContextOverflow(ctx, args, errMessage);
    return ctx.retryTurn();
  }
  if (isBudgetExceededError(err)) return emitBudgetError(ctx, args, turnStart, err);
  if (isSessionPromptError(err)) return emitPromptError(ctx, args, turnStart, err);
  debugLog(`[PiWorkflowAdapter] session turn fallback: ${(err as Error).message.slice(0, 160)}`);
  return false;
}
