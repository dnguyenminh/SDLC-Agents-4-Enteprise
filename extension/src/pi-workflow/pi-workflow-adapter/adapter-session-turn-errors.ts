/**
 * SA4E-445 — the ERROR paths of ONE session turn.
 *
 * A context overflow is auto-compacted + retried ONCE (the real n_ctx is
 * learned from the provider error). A context-budget rejection or a session
 * prompt error CLAIMS the turn (the actionable chat:error is the only
 * output — the legacy engine is never invoked with the oversized prompt).
 *
 * SA4E-454 1D-2: the 429 path lives in ./adapter-session-429.ts and runs
 * BEFORE `endTurn(..., 'FAILED')` so a retryable rate limit never marks the
 * engine step failed just to retry it.
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import { isBudgetExceededError } from '../../pi-agent/budget-gate.js';
import { isSessionPromptError, type SessionPromptError } from '../session-host/prompt-error.js';
import { debugLog } from '../../debug-logger';
import { evictSessionHost } from '../session-host/registry.js';
import { parseExceedContextWindow } from '../pi-adapter-context-probe.js';
import { getProviderContext, learnNCtx } from '../peer/session-gateway-state.js';
import { clear429State, emitPromptError, handle429Error, isRetryableProviderError } from './adapter-session-429.js';
import { deliverFallbackCoordinatorReport } from '../session-host/coordinator-fallback-delivery.js';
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
function emitSessionPromptError(ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number, err: SessionPromptError): boolean {
  return emitPromptError(ctx, args, turnStart, err);
}

/**
 * SA4E-454 dot 8.7.1 P0 #3 — the workers already finished the delegation; when
 * the coordinator dies (400 exhausted retry / budget / prompt error) the
 * deterministic fallback report built from THEIR findings MUST still reach the
 * user (live `01a28209`: 16 workers × 3 rounds done, coordinator died 400, the
 * UI got a blank error and `delivered-report.json` was never written). The
 * delivery reuses the EXACT pattern of `adapter-session-turn-stream.ts` and
 * `deliverFallbackCoordinatorReport` persists the artifact on disk.
 */
async function deliverFallbackAfterWorkers(
  ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number,
): Promise<boolean> {
  const fallback = await deliverFallbackCoordinatorReport(ctx.workspaceRoot, args.originTabId, args.chatInput);
  if (!fallback) return false;
  // SA4E-454: a NEW stream id so the fallback report renders as its OWN bubble
  // at the very BOTTOM (right after the `⚡ child →` blocks) — reusing the old
  // turnStreamId buried it inside a stream the user had to scroll UP to find.
  const fallbackStreamId = `${args.turnStreamId}-fallback`;
  ctx.streamHandler.setOriginTabId(args.originTabId);
  ctx.streamHandler.emitToken('pi', fallback, fallbackStreamId);
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, fallbackStreamId);
  return true;
}

/** Handle a failed turn (429 first, then the overflow retry + actionable errors). */
export async function handleTurnError(
  ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, err: unknown,
): Promise<boolean> {
  const errMessage = (err as Error)?.message || String(err);
  // SA4E-454 1D-2: retryable provider errors (429 + NVIDIA NIM DEGRADED 400) NEVER endTurn('FAILED') first — cooldown + retry.
  if (isRetryableProviderError(errMessage)) {
    return handle429Error(ctx, args, state, turnStart, errMessage);
  }

  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', errMessage);
  if (isContextOverflowError(errMessage) && !args.isRetry) {
    await recoverFromContextOverflow(ctx, args, errMessage);
    // SA4E-454 dot 8.4.1 Muc 5: PRESERVE the [AUTO-DELEGATION] summary — the
    // retry must not collapse to the 45-char original request (and the gate
    // is re-locked by buildTurnPlan since the summary travels with the retry).
    return ctx.retryTurn(state.autoDelegation ? { autoDelegation: state.autoDelegation } : undefined);
  }
  // dot 8.7.1 P0 #3: workers already ran the delegation — never lose their report.
  if ((state.autoDelegation || args.preservedAutoDelegation) && (await deliverFallbackAfterWorkers(ctx, args, turnStart))) return true;
  if (isBudgetExceededError(err)) return emitBudgetError(ctx, args, turnStart, err);
  if (isSessionPromptError(err)) return emitSessionPromptError(ctx, args, turnStart, err);
  debugLog(`[PiWorkflowAdapter] session turn fallback: ${errMessage.slice(0, 160)}`);
  return false;
}

/** Clear the 429 cooldown of a tab when its turn settles successfully. */
export function note429TurnSuccess(tabId: string): void {
  clear429State(tabId);
}
