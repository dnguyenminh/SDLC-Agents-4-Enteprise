/**
 * SA4E-445 — the session-first turn body (SA4E-334 Option A).
 *
 * Routes one turn through a real AgentSession. Returns true when the session
 * handled the turn; any failure returns false and the caller uses the legacy
 * engine path.
 *
 * The body is split across the sibling modules so every helper stays under
 * the repo standard (200 lines/file, 20 logical SLOC/function):
 *   - adapter-session-turn-types.ts  (the explicit context + the contracts)
 *   - adapter-session-turn-host.ts    (the credentials + the session host)
 *   - adapter-session-turn-result.ts  (the final text + the history mirror)
 *   - adapter-session-turn-errors.ts  (the overflow retry + the chat:error)
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { SessionHost, SessionTurnResult } from '../session-host/types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { getSetting } from '../../config/settings-migration.js';
import { DEFAULT_STREAM_LOOP_MAX_CONTINUES, normalizeStreamLoopMaxContinues } from '../stream-loop-continuation.js';
import { harnessThinkingCapOverride } from './thinking-budget-cap-window.js';
import { runStreamLoopTurn, type LoopPromptTurnFn } from './session-turn-stream-loop.js';
import { noteCoordinatorLanguage } from '../peer/coordinator-language.js';
import type { StreamLoopOutcome, StreamLoopTurnInput } from './session-turn-types.js';
import { createTurnHost, providerKeyMissing, readTurnProviderConfig } from './adapter-session-turn-host.js';
import { emitFinalText, logSessionTurn, mirrorTurnHistory } from './adapter-session-turn-result.js';
import { handleTurnError, note429TurnSuccess } from './adapter-session-turn-errors.js';
import type {
  DoneOutcome, SessionTurnArgs, SessionTurnCtx, TurnPlan, TurnState,
} from './adapter-session-turn-types.js';

export type { SessionTurnArgs, SessionTurnCtx, TurnPlan, TurnState } from './adapter-session-turn-types.js';

/** The bounded stream-loop budget (how many continuations the turn may take). */
function resolveMaxContinues(): number {
  return normalizeStreamLoopMaxContinues(
    getSetting<number>('chat.streamLoopMaxContinues', 'streamLoopMaxContinues', DEFAULT_STREAM_LOOP_MAX_CONTINUES)
  );
}

/** Build the prompt plan (auto-delegation summary + the loop budget). */
async function buildTurnPlan(ctx: SessionTurnCtx, args: SessionTurnArgs, tabId: string): Promise<TurnPlan> {
  // SA4E-445 Vòng 2.5: the ORIGINAL USER REQUEST is known HERE (every turn of
  // every path) ⇒ the report language of this coordinator is noted before any
  // delegation happens. The consolidated summary reads it back later (the
  // async path finalises the workers in a background task).
  noteCoordinatorLanguage(tabId, args.chatInput);
  const maxContinues = resolveMaxContinues();
  // SA4E-454 dot 8.4.1 Muc 5: an overflow retry PRESERVES the summary of the
  // original turn (the tab is already in `autoDelegatedTabs` — a re-delegation
  // would return undefined and drop the 7.759-char worker summary).
  const autoDelegation = args.preservedAutoDelegation
    ?? await ctx.maybeAutoDelegate(tabId, args.chatInput, args.turnStreamId);
  const effectivePrompt = autoDelegation ? `${args.chatInput}\n\n${autoDelegation}` : args.chatInput;
  return { effectivePrompt, maxContinues, autoDelegation };
}

/** The RESOLVED window of ONE turn (dot 8.5 Muc 4 — the host truth wins). */
function turnNCtxOf(ctx: SessionTurnCtx, host: SessionHost): number | undefined {
  return host.getContextWindow?.() ?? ctx.getDetectedContextWindow() ?? ctx.getModelContextWindow?.();
}

/** The loop input of ONE turn (the prompt + the stream callbacks). */
function turnLoopInput(ctx: SessionTurnCtx, args: SessionTurnArgs, host: SessionHost, tabId: string, plan: TurnPlan): StreamLoopTurnInput<SessionTurnResult> {
  const nCtx = turnNCtxOf(ctx, host);
  return {
    promptTurn: host.promptTurn as unknown as LoopPromptTurnFn,
    streamHandler: ctx.streamHandler,
    initialPrompt: plan.effectivePrompt,
    firstStreamId: args.turnStreamId,
    firstAttemptOpts: ctx.pendingTurnImages && ctx.pendingTurnImages.length > 0 ? { images: ctx.pendingTurnImages } : undefined,
    maxContinues: plan.maxContinues,
    timeoutMs: args.timeoutMs,
    onToolEvent: (e) => ctx.postToolLiveEvent(e as ToolLiveEvent),
    abortActiveSession: () => { void import('../session-host/registry.js').then(m => m.abortSessionHost(ctx.workspaceRoot, tabId)).catch(() => {}); },
    sessionId: tabId,
    workspaceRoot: ctx.workspaceRoot,
    nCtx,
    // SA4E-454: the user override of the thinking ceiling is read ONCE per
    // turn (the per-token loop must never touch the VS Code configuration).
    thinkingCapChars: harnessThinkingCapOverride(),
    originalTask: args.chatInput,
  };
}

/** Run the bounded stream loop (the tool gate is reopened right after). */
async function runTurnLoop(ctx: SessionTurnCtx, args: SessionTurnArgs, host: SessionHost, tabId: string, plan: TurnPlan): Promise<StreamLoopOutcome<SessionTurnResult>> {
  try {
    return await runStreamLoopTurn<SessionTurnResult>(turnLoopInput(ctx, args, host, tabId, plan));
  } finally {
    // SA4E-445 X7: always reopen the tool gate after the synthesis turn.
    if (plan.autoDelegation) host.setCoordinatorGate?.(false);
  }
}

/**
 * Prepare the turn: credentials + the host + the engine step handle.
 *
 * SA4E-454 1D-2: a 429 fallback override is SESSION-SCOPED — it becomes the
 * host-creation model id AND is applied on the cached live session via
 * `setModelId` (persist:false). The global `llm.model` setting is NEVER
 * written. An unresolvable fallback model returns undefined so the 429
 * handler advances to the NEXT fallback instead of failing the turn.
 */
async function prepareTurn(ctx: SessionTurnCtx, args: SessionTurnArgs, tabId: string, state: TurnState): Promise<SessionHost | undefined> {
  const cfg = await readTurnProviderConfig(ctx);
  if (providerKeyMissing(cfg)) return undefined;
  await ctx.detectContextWindowEarly();
  const effectiveCfg = args.overrideModelId ? { ...cfg, configuredModelId: args.overrideModelId } : cfg;
  const host = await createTurnHost(ctx, effectiveCfg, args.state, args.role, tabId);
  if (args.overrideModelId && host.setModelId && !(await host.setModelId(args.overrideModelId))) return undefined;
  state.engineStep = await ctx.engineLifecycle?.beginTurn(tabId, host.getEnginePin?.()?.runId, args.chatInput);
  return host;
}

/** Report the timeout (the turn is claimed — the legacy path is NOT used). */
async function handleTurnTimeout(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, tabId: string, turnStart: number, interruptedStreamId: string): Promise<boolean> {
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'FAILED', 'PI_SESSION_TIMEOUT');
  void import('../session-host/registry.js').then(m => m.abortSessionHost(ctx.workspaceRoot, tabId)).catch(() => {});
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, interruptedStreamId);
  ctx.onEvent({
    type: 'chat:error',
    code: 'PI_SESSION_TIMEOUT',
    message: `Session turn timed out after ${Math.round(args.timeoutMs / 1000)}s. Narrow the scope and retry.`,
    retryable: true,
    originTabId: tabId,
  } as ChatExtToWebviewMessage);
  return true;
}

/** Close the turn: the final text + the history mirror. */
async function handleTurnSuccess(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, tabId: string, turnStart: number, outcome: DoneOutcome): Promise<boolean> {
  const { res, sawToken, finalStreamId, continuationPrompts } = outcome;
  const finalText = res && typeof res.text === 'string' ? res.text : '';
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'DONE', finalText.slice(0, 200));
  // SA4E-454 review fix: a settled turn clears the tab's 429 cooldown —
  // otherwise a recovered rate limit would keep downgrading later turns.
  note429TurnSuccess(tabId);
  emitFinalText(ctx, res, sawToken, finalStreamId, turnStart, finalText);
  mirrorTurnHistory(ctx, args, args.state, continuationPrompts, finalText);
  if (res?.sessionFile) logSessionTurn(ctx, res, finalText, outcome);
  return true;
}

/**
 * Route the turn through a real AgentSession (SA4E-334 Option A).
 * Returns true when the session handled the turn.
 */
export async function runSessionTurn(ctx: SessionTurnCtx, args: SessionTurnArgs): Promise<boolean> {
  const turnStart = Date.now();
  const state: TurnState = {};
  try {
    const tabId = args.originTabId;
    const host = await prepareTurn(ctx, args, tabId, state);
    if (!host) return false;
    // SA4E-391 cross-tab routing: stamp THIS turn's tab id onto every stream
    // event it produces (the running turn owns the StreamHandler origin).
    ctx.streamHandler.setOriginTabId(tabId);
    const plan = await buildTurnPlan(ctx, args, tabId);
    state.autoDelegation = plan.autoDelegation; // dot 8.4.1 Muc 5: the summary survives an overflow retry
    // SA4E-445 X7: after a blocking autoDelegation the coordinator is in its
    // SYNTHESIS phase — lock find/ls/read/grep/code_search at the SDK layer.
    if (plan.autoDelegation) host.setCoordinatorGate?.(true);
    const outcome = await runTurnLoop(ctx, args, host, tabId, plan);
    if (outcome.kind === 'timeout') return await handleTurnTimeout(ctx, args, state, tabId, turnStart, outcome.interruptedStreamId);
    return await handleTurnSuccess(ctx, args, state, tabId, turnStart, outcome);
  } catch (err) {
    return await handleTurnError(ctx, args, state, turnStart, err);
  }
}
