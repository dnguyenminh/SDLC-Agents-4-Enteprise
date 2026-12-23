/** SA4E-445 — session-first turn body (Option A), split across sibling modules. */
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
import { emitFinalText, logSessionTurn, mirrorTurnHistory, fireAgentStopHooks } from './adapter-session-turn-result.js';
import { getTurnAccessMode } from './adapter-auto-delegate.js';
import { createCompactionEscalationHook } from '../peer/context-pressure-escalation.js';
import { describeWorkspaceShape } from './adapter-workspace-shape.js';
import { handleTurnError, note429TurnSuccess } from './adapter-session-turn-errors.js';
import { deliverFallbackCoordinatorReport } from '../session-host/coordinator-fallback-delivery.js';
import { debugLog } from '../../debug-logger';
import type {
  DoneOutcome, SessionTurnArgs, SessionTurnCtx, TurnPlan, TurnState,
} from './adapter-session-turn-types.js';
import { ensureAgentPersonaDigest } from '../peer/agent-persona-digest.js';

export type { SessionTurnArgs, SessionTurnCtx, TurnPlan, TurnState } from './adapter-session-turn-types.js';

/** The bounded stream-loop budget (how many continuations the turn may take). */
function resolveMaxContinues(): number {
  return normalizeStreamLoopMaxContinues(
    getSetting<number>('chat.streamLoopMaxContinues', 'streamLoopMaxContinues', DEFAULT_STREAM_LOOP_MAX_CONTINUES)
  );
}

/** Build the prompt plan (auto-delegation summary + the loop budget). */
async function buildTurnPlan(ctx: SessionTurnCtx, args: SessionTurnArgs, tabId: string): Promise<TurnPlan> {
  // SA4E-445 Vòng 2.5: record user request language before any delegation.
  noteCoordinatorLanguage(tabId, args.chatInput);
  const maxContinues = resolveMaxContinues();
  // SA4E-454 8.4.1 Mục 5: overflow retry preserves original summary.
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
    firstAttemptOpts: {
      ...(ctx.pendingTurnImages && ctx.pendingTurnImages.length > 0 ? { images: ctx.pendingTurnImages } : {}),
      ...(!plan.autoDelegation && ctx.llmProvider ? {
        onCompactionEnd: createCompactionEscalationHook({
          provider: ctx.llmProvider, task: args.chatInput,
          workspaceShape: describeWorkspaceShape(ctx.workspaceRoot),
          deciderOpts: { signal: args.abortSignal, kb: ctx.mcpBridge, source: tabId, workspaceRoot: ctx.workspaceRoot },
          onRecommendedDelegate: (d, s) => ctx.onEvent({ type: 'chat:workingStatus', working: true, label: `⚡ Context pressure (${s.compactionCount} compactions) — router recommends delegate [${d.roles.join(', ')}]`, tabId } as ChatExtToWebviewMessage),
        }).onCompactionEnd,
      } : {}),
    },
    maxContinues: plan.maxContinues,
    timeoutMs: args.timeoutMs,
    onToolEvent: (e) => ctx.postToolLiveEvent(e as ToolLiveEvent),
    abortActiveSession: () => { void import('../session-host/registry.js').then(m => m.abortSessionHost(ctx.workspaceRoot, tabId)).catch(() => {}); },
    sessionId: tabId,
    workspaceRoot: ctx.workspaceRoot,
    nCtx,
    // SA4E-454: read user override of thinking ceiling once per turn.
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

/** Prepare the turn: credentials + host + engine step handle.
 *  SA4E-454 1D-2: 429 fallback override is session-scoped (persist:false). */
async function prepareTurn(ctx: SessionTurnCtx, args: SessionTurnArgs, tabId: string, state: TurnState): Promise<SessionHost | undefined> {
  const cfg = await readTurnProviderConfig(ctx);
  if (providerKeyMissing(cfg)) return undefined;
  await ctx.detectContextWindowEarly();
  const effectiveCfg = args.overrideModelId ? { ...cfg, configuredModelId: args.overrideModelId } : cfg;
  const host = await createTurnHost(ctx, effectiveCfg, args.state, args.role, tabId, args.chatInput);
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

/** SA4E-454 — a `stop=length` synthesis (truncated mid-table, live `01a290d2`:
 *  cut at `| F`) gets the deterministic fallback as a NEW `-fallback` bubble. */
async function deliverTruncatedSynthesisFallback(ctx: SessionTurnCtx, args: SessionTurnArgs, turnStart: number, finalStreamId: string): Promise<void> {
  const fallback = await deliverFallbackCoordinatorReport(ctx.workspaceRoot, args.originTabId, args.chatInput);
  if (!fallback) return;
  const note = 'Báo cáo trước bị cắt do chạm trần token (`stop=length`) — đính kèm đầy đủ kết quả host-verified bên dưới.\n\n';
  const fallbackStreamId = `${finalStreamId}-fallback`;
  ctx.streamHandler.setOriginTabId(args.originTabId);
  ctx.streamHandler.emitToken('pi', note + fallback, fallbackStreamId);
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, fallbackStreamId);
}

/** A truncated [AUTO-DELEGATION] synthesis (stop=length) is NOT a complete report. */
function isTruncatedSynthesis(res: SessionTurnResult | undefined, state: TurnState, args: SessionTurnArgs, finalText: string): boolean {
  return res?.stopReason === 'length'
    && Boolean(state.autoDelegation || args.preservedAutoDelegation)
    && finalText.trim().length > 0;
}

/** Close the turn: the final text + the history mirror. Exported for the stop=length fallback test. */
export async function handleTurnSuccess(ctx: SessionTurnCtx, args: SessionTurnArgs, state: TurnState, tabId: string, turnStart: number, outcome: DoneOutcome): Promise<boolean> {
  const { res, sawToken, finalStreamId, continuationPrompts } = outcome;
  const finalText = res && typeof res.text === 'string' ? res.text : '';
  await ctx.engineLifecycle?.endTurn(state.engineStep, 'DONE', finalText.slice(0, 200));
  // SA4E-454 review fix: a settled turn clears the tab's 429 cooldown —
  // otherwise a recovered rate limit would keep downgrading later turns.
  note429TurnSuccess(tabId);
  emitFinalText(ctx, res, sawToken, finalStreamId, turnStart, finalText);
  // SA4E-454: a truncated synthesis is NOT a complete report — append the
  // deterministic fallback so the user never receives a cut `| F` table alone.
  if (isTruncatedSynthesis(res, state, args, finalText)) {
    debugLog('[TruncatedSynthesis] stop=length on an [AUTO-DELEGATION] turn — appending the host-verified fallback report');
    await deliverTruncatedSynthesisFallback(ctx, args, turnStart, finalStreamId);
  }
  mirrorTurnHistory(ctx, args, args.state, continuationPrompts, finalText);
  if (res?.sessionFile) logSessionTurn(ctx, res, finalText, outcome);
  // SA4E-454 Part B: fire agentStop hooks after turn completes (fire-and-forget)
  void fireAgentStopHooks(ctx);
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

    // SA4E-445 fix: warm the agent persona digest cache for the current role (non-blocking, fail-open).
    // This populates .pi/cache/agent-persona-digests.json with hardConstraints for the current role,
    // which are then injected into compaction summaries via roleBoundaries.
    if (args.role) {
      const llmProvider = ctx.llmProvider;
      const providerFn = llmProvider ? async (prompt: string) => {
        const result = await llmProvider.chat([{ role: 'user', content: prompt }], { disableThinking: true });
        return result;
      } : undefined;
      void ensureAgentPersonaDigest(args.role, ctx.workspaceRoot, providerFn).catch(() => {});
    }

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
    const isReadOnly = getTurnAccessMode(tabId) === 'read-only';
    host.setReadOnlyAccess?.(isReadOnly);
    let outcome: StreamLoopOutcome<SessionTurnResult>;
    try {
      outcome = await runTurnLoop(ctx, args, host, tabId, plan);
    } finally {
      if (isReadOnly) host.setReadOnlyAccess?.(false);
    }
    if (outcome.kind === 'timeout') return await handleTurnTimeout(ctx, args, state, tabId, turnStart, outcome.interruptedStreamId);
    return await handleTurnSuccess(ctx, args, state, tabId, turnStart, outcome);
  } catch (err) {
    return await handleTurnError(ctx, args, state, turnStart, err);
  }
}
