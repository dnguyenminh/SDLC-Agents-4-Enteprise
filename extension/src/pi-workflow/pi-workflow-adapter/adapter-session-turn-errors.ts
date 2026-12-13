/**
 * SA4E-445 — the ERROR paths of ONE session turn.
 *
 * A context overflow is auto-compacted + retried ONCE (the real n_ctx is
 * learned from the provider error). A context-budget rejection or a session
 * prompt error CLAIMS the turn (the actionable chat:error is the only
 * output — the legacy engine is never invoked with the oversized prompt).
 *
 * SA4E-454 1D-2: 429 (rate limit) handling with cooldown, max 2 retries,
 * abort signal on user Stop, and fallback model via provider API.
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import { isBudgetExceededError } from '../../pi-agent/budget-gate.js';
import { isSessionPromptError, type SessionPromptError } from '../session-host/prompt-error.js';
import { debugLog } from '../../debug-logger';
import { evictSessionHost } from '../session-host/registry.js';
import { parseExceedContextWindow } from '../pi-adapter-context-probe.js';
import { getProviderContext, learnNCtx } from '../peer/session-gateway-state.js';
import { readTurnProviderConfig } from './adapter-session-turn-host.js';
import type { SessionTurnArgs, SessionTurnCtx, TurnState } from './adapter-session-turn-types.js';
import * as vscode from 'vscode';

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

/** Is the error a 429 (rate limit) — can be retried with backoff? */
export function isRateLimitError(errMessage: string): boolean {
  return errMessage.includes('429') ||
    errMessage.includes('rate limit') ||
    errMessage.includes('rate_limit') ||
    (errMessage.includes('429') && errMessage.includes('Too Many Requests'));
}

/** Parse Retry-After header value (seconds) from error message, or return undefined. */
function parseRetryAfter(errMessage: string): number | undefined {
  // Try to find Retry-After: N pattern
  const match = errMessage.match(/Retry-After:\s*(\d+)/i);
  if (match) return Math.floor(Number(match[1]));
  // Try to find retry_after in JSON
  const jsonMatch = errMessage.match(/"retry_after"\s*:\s*(\d+)/i);
  if (jsonMatch) return Math.floor(Number(jsonMatch[1]));
  return undefined;
}

/** 429 cooldown state per tab. */
const rateLimitState = new Map<string, { attempt: number; last429: number }>();

/** Record a 429 hit for a tab and return the attempt number and delay (ms). */
function record429Hit(tabId: string): { attempt: number; delayMs: number } {
  const now = Date.now();
  const state = rateLimitState.get(tabId) ?? { attempt: 0, last429: 0 };
  state.attempt += 1;
  state.last429 = now;
  rateLimitState.set(tabId, state);
  // Cooldown: Retry-After from header, or 15s → 30s exponential backoff
  // First retry: 15s, second: 30s
  const delayMs = state.attempt === 1 ? 15000 : 30000;
  return { attempt: state.attempt, delayMs };
}

/** Clear 429 state for a tab (called on success or when giving up). */
function clear429State(tabId: string): void {
  rateLimitState.delete(tabId);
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

/** Handle a failed turn (the context-overflow retry + the actionable errors + 429 handling). */
export async function handleTurnError(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, err: unknown): Promise<boolean> {
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', (err as Error)?.message);
  const errMessage = (err as Error)?.message || String(err);

  // SA4E-454 1D-2: 429 handling with cooldown, max 2 retries, abort signal, fallback model
  if (isRateLimitError(errMessage)) {
    const tabId = args.originTabId;
    const { attempt, delayMs: defaultDelayMs } = record429Hit(tabId);
    
    if (attempt > 2) {
      // Max 2 retries exhausted — try fallback model
      clear429State(tabId);
      return await tryFallbackModel(ctx, args, errMessage);
    }
    
    // Get cooldown (Retry-After from header or 15s/30s)
    const retryAfterSec = parseRetryAfter(errMessage);
    const delayMs = retryAfterSec ? retryAfterSec * 1000 : defaultDelayMs;
    
    // Emit retry event with cooldown info
    ctx.streamHandler.setOriginTabId(args.originTabId);
    ctx.streamHandler.emitRetry('pi-agent', attempt, 2, delayMs, `Rate limited (429)`, args.turnStreamId, true);
    
    // Wait for cooldown with abort signal support
    const abortSignal = args.abortSignal;
    try {
      await waitWithAbort(delayMs, abortSignal);
    } catch {
      // Aborted by user Stop
      clear429State(args.originTabId);
      ctx.onEvent({
        type: 'chat:error',
        code: 'PI_TURN_CANCELLED',
        message: 'Turn cancelled by user during rate limit cooldown',
        retryable: false,
        originTabId: args.originTabId,
      } as ChatExtToWebviewMessage);
      return true;
    }
    
    // Retry the turn
    return ctx.retryTurn();
  }
  
  if (isContextOverflowError(errMessage) && !args.isRetry) {
    await recoverFromContextOverflow(ctx, args, errMessage);
    return ctx.retryTurn();
  }
  if (isBudgetExceededError(err)) return emitBudgetError(ctx, args, turnStart, err);
  if (isSessionPromptError(err)) return emitPromptError(ctx, args, turnStart, err);
  debugLog(`[PiWorkflowAdapter] session turn fallback: ${(err as Error).message.slice(0, 160)}`);
  return false;
}

/** Wait with abort signal support. */
async function waitWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (!abortSignal) {
    await new Promise(resolve => setTimeout(resolve, ms));
    return;
  }
  if (abortSignal.aborted) throw new Error('Aborted');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, ms);
    abortSignal.addEventListener('abort', () => {
      clearTimeout(timeout);
      reject(new Error('Aborted'));
    });
  });
}

/** Try to switch to a fallback model and retry the turn. */
async function tryFallbackModel(ctx: SessionTurnCtx, args: SessionTurnArgs, errMessage: string): Promise<boolean> {
  const provider = getProviderContext();
  if (!provider?.providerId) return false;
  
  // Get fallback models from provider config
  const providerConfig = await readTurnProviderConfig(ctx);
  const fallbackModels = providerConfig.fallbackModelIds ?? [];
  if (fallbackModels.length === 0) return false;
  
  // Try each fallback model by updating the provider config and retrying
  for (const fallbackModel of fallbackModels) {
    // Skip if fallback model is the same as current
    const currentModel = providerConfig.configuredModelId;
    if (fallbackModel === currentModel) continue;
    
    debugLog(`[PiWorkflowAdapter] Attempting fallback to ${fallbackModel} after rate limit exhaustion`);
    
    // Update the provider config with the fallback model
    const config = vscode.workspace.getConfiguration('sdlcAgents');
    try {
      await config.update('llm.model', fallbackModel, vscode.ConfigurationTarget.Global);
      debugLog(`[PiWorkflowAdapter] Switched to fallback model: ${fallbackModel}`);
    } catch (err) {
      debugLog(`[PiWorkflowAdapter] Failed to update model config: ${(err as Error).message}`);
      continue;
    }
    
    // Reset 429 state and retry the turn with the new model
    clear429State(args.originTabId);
    const retryResult = await ctx.retryTurn();
    if (retryResult) return true; // Retry succeeded
    // If retry failed, continue to next fallback model
  }
  
  // All fallbacks exhausted — emit actionable error with retryable: true
  clear429State(args.originTabId);
  const { SESSION_PROMPT_ERROR_CODE } = await import('../session-host/prompt-error.js');
  return emitPromptError(ctx, args, Date.now(), {
    code: SESSION_PROMPT_ERROR_CODE,
    message: `Rate limit exceeded after 2 retries and ${fallbackModels.length} fallback model(s) exhausted. Last error: ${errMessage}`,
  } as SessionPromptError);
}
