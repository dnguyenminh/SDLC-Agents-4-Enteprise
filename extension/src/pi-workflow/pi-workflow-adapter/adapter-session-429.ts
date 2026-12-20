/**
 * SA4E-454 1D-2 — 429 cooldown, real abort, and SESSION-SCOPED model fallback.
 *
 * Hard rules:
 *  - never write `llm.model` to the global VS Code configuration;
 *  - the fallback changes the model on the CURRENT AgentSession only;
 *  - `endTurn(..., 'FAILED')` runs ONLY on the terminal branch — never before
 *    a 429 retry;
 *  - when no fallback remains the turn is claimed with a retryable
 *    `chat:error` (never `return false` into the legacy engine).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import { SessionPromptError } from '../session-host/prompt-error.js';
import { readTurnProviderConfig } from './adapter-session-turn-host.js';
// SA4E-454: the coordinator's backoff is the SAME formula as the workers' —
// peer429DelayMs is the single source of truth (Retry-After wins, else
// exponential 2s·2^n CAPPED at 180s, then Equal Jitter over [half, cap]).
import { peer429DelayMs } from '../peer/peer-transient-policy.js';
import type { SessionTurnArgs, SessionTurnCtx, TurnState } from './adapter-session-turn-types.js';

/**
 * Max same-model 429 retries before the fallback chain starts.
 * SA4E-454 dot 8.7.11: 2 → 10, ALIGNING OpenCode's own model-retry policy
 * (`packages/core/src/model-retry.ts`: 10 retries, exponential 2s capped
 * 10s/gap ≈ 84s). The fallback chain still runs after these.
 */
export const MAX_429_RETRIES = 10;

/** Is the error a 429 (rate limit) — can be retried with backoff? */
export function isRateLimitError(errMessage: string): boolean {
  return errMessage.includes('429') ||
    errMessage.includes('rate limit') ||
    errMessage.includes('rate_limit') ||
    errMessage.includes('Too Many Requests');
}

/**
 * SA4E-454: NVIDIA NIM's transient tool-router overload — while the function
 * registry warms up it answers HTTP 400 `DEGRADED function cannot be invoked`.
 * It is NOT a fatal 400: a cooldown + retry recovers it (the worker-side
 * counterpart is `isTransientText` in peer/peer-transient-policy.ts).
 */
const DEGRADED_FUNCTION_PATTERN = /degraded function|function.*cannot be invoked/i;

/** Is DEGRADED-function overload (NVIDIA NIM HTTP 400) — wait + retry, not fatal? */
export function isDegradedFunctionError(errMessage: string): boolean {
  return DEGRADED_FUNCTION_PATTERN.test(errMessage);
}

/** Is the provider error retryable at the turn seam (429 rate limit OR DEGRADED overload)? */
export function isRetryableProviderError(errMessage: string): boolean {
  return isRateLimitError(errMessage) || isDegradedFunctionError(errMessage);
}

/** Parse Retry-After (seconds) from the error text, when present. */
export function parseRetryAfter(errMessage: string): number | undefined {
  const header = errMessage.match(/Retry-After:\s*(\d+)/i);
  if (header) return Math.floor(Number(header[1]));
  const json = errMessage.match(/"retry_after"\s*:\s*(\d+)/i);
  return json ? Math.floor(Number(json[1])) : undefined;
}

/** 429 cooldown state per tab. */
const rateLimitState = new Map<string, { attempt: number; last429: number }>();

/**
 * LEGACY fixed 429 cooldown (10s). SA4E-454: the coordinator now uses
 * `peer429DelayMs` (exponential + Equal Jitter, 180s cap) so its backoff curve
 * matches the workers' 100%; this constant is kept ONLY for backward compat with
 * old tests/imports (it is no longer the delay `record429Hit` returns).
 */
export const COOLDOWN_429_MS = 10000;

/** Record one retryable-provider hit; returns the attempt + the `peer429DelayMs` backoff. */
export function record429Hit(tabId: string, errMessage?: string): { attempt: number; delayMs: number } {
  const now = Date.now();
  const state = rateLimitState.get(tabId) ?? { attempt: 0, last429: 0 };
  state.attempt += 1;
  state.last429 = now;
  rateLimitState.set(tabId, state);
  return { attempt: state.attempt, delayMs: peer429DelayMs(errMessage ?? '', state.attempt - 1) };
}

/** Clear the 429 state of a tab (success or terminal give-up). */
export function clear429State(tabId: string): void {
  rateLimitState.delete(tabId);
}

/** Wait `ms`, rejecting immediately when the abort signal fires. */
export async function waitWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (!abortSignal) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return;
  }
  if (abortSignal.aborted) throw new Error('Aborted');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    abortSignal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    }, { once: true });
  });
}

/** Report the session prompt error (always retryable at the webview seam). */
export function emitPromptError(
  ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number, err: SessionPromptError,
): boolean {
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

/** The first fallback index: after the current model when listed, else index 0. */
export function firstFallbackIndex(fallbackModelIds: readonly string[], currentModel: string): number {
  const at = fallbackModelIds.indexOf(currentModel);
  return at >= 0 ? at + 1 : 0;
}

/** Emit the retry event + working-status line for one cooldown (DEGRADED shows an honest label). */
function emit429Retry(ctx: SessionTurnCtx, args: SessionTurnArgs, attempt: number, delayMs: number, errMessage: string): void {
  ctx.streamHandler.setOriginTabId(args.originTabId);
  const label = isDegradedFunctionError(errMessage)
    ? `Provider overloaded (DEGRADED) — chờ ${Math.round(delayMs / 1000)}s rồi thử lại (lần ${attempt}/${MAX_429_RETRIES})…`
    : 'Rate limited (429)';
  ctx.streamHandler.emitRetry('pi-agent', attempt, MAX_429_RETRIES, delayMs, label, args.turnStreamId, true);
}

/** Terminal branch: no fallback left — claim the turn with a retryable error. */
async function emit429Exhausted(
  ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, errMessage: string,
): Promise<boolean> {
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', errMessage);
  clear429State(args.originTabId);
  return emitPromptError(ctx, args, turnStart, new SessionPromptError(
    `Rate limit exceeded after ${MAX_429_RETRIES} retries and all fallback models. Last error: ${errMessage}`,
  ));
}

/** Try the remaining fallback models on the SAME session (no global settings write). */
async function tryFallbackModels(
  ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, errMessage: string,
): Promise<boolean> {
  const cfg = await readTurnProviderConfig(ctx);
  const fallbacks = (cfg.fallbackModelIds ?? []).filter(Boolean);
  const current = args.overrideModelId ?? cfg.configuredModelId ?? '';
  let nextIndex = args.fallbackIndex ?? firstFallbackIndex(fallbacks, current);
  while (nextIndex < fallbacks.length) {
    const handled = await ctx.retryTurn({ overrideModelId: fallbacks[nextIndex], fallbackIndex: nextIndex + 1 });
    if (handled) return true;
    nextIndex += 1;
  }
  return emit429Exhausted(ctx, args, state, turnStart, errMessage);
}

/** The user aborted during the cooldown — cancelled, NOT failed, no retry. */
function emit429Cancelled(ctx: SessionTurnCtx, args: SessionTurnArgs): boolean {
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

/** Handle one 429 turn error (cooldown retry first, fallback chain after). */
export async function handle429Error(
  ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, turnStart: number, errMessage: string,
): Promise<boolean> {
  // SA4E-454: record429Hit → peer429DelayMs already honors Retry-After (capped)
  // AND applies the exponential + Equal Jitter backoff — the workers' exact curve.
  const { attempt, delayMs } = record429Hit(args.originTabId, errMessage);
  if (attempt > MAX_429_RETRIES) {
    return tryFallbackModels(ctx, args, state, turnStart, errMessage);
  }
  emit429Retry(ctx, args, attempt, delayMs, errMessage);
  try {
    await waitWithAbort(delayMs, args.abortSignal);
  } catch {
    return emit429Cancelled(ctx, args);
  }
  return ctx.retryTurn({ overrideModelId: args.overrideModelId, fallbackIndex: args.fallbackIndex });
}
