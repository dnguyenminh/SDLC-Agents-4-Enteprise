/**
 * SA4E-445 — the stream-loop half of ONE session turn: the prompt plan
 * (auto-delegation summary + loop budget) and the bounded stream loop.
 * Split out of ./adapter-session-turn-stream.ts (repo standard: ≤200 lines/file).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { SessionHost, SessionTurnResult } from '../session-host/types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { getSetting } from '../../config/settings-migration.js';
import { DEFAULT_STREAM_LOOP_MAX_CONTINUES, normalizeStreamLoopMaxContinues } from '../stream-loop-continuation.js';
import { harnessThinkingCapOverride } from './thinking-budget-cap-window.js';
import { runStreamLoopTurn, type LoopPromptTurnFn } from './session-turn-stream-loop.js';
import { coordinatorLanguageLine, noteCoordinatorLanguage } from '../peer/coordinator-language.js';
import type { StreamLoopOutcome, StreamLoopTurnInput } from './session-turn-types.js';
import { createCompactionEscalationHook } from '../peer/context-pressure-escalation.js';
import { describeWorkspaceShape } from './adapter-workspace-shape.js';
import type { SessionTurnArgs, SessionTurnCtx, TurnPlan } from './adapter-session-turn-types.js';
import { bindHostAbort } from './adapter-session-turn-abort.js';
/** The bounded stream-loop budget (how many continuations the turn may take). */
function resolveMaxContinues(): number {
  return normalizeStreamLoopMaxContinues(
    getSetting<number>('chat.streamLoopMaxContinues', 'streamLoopMaxContinues', DEFAULT_STREAM_LOOP_MAX_CONTINUES)
  );
}

/** Build the prompt plan (the LLM's own brief + the loop budget). */
export async function buildTurnPlan(ctx: SessionTurnCtx, args: SessionTurnArgs, tabId: string): Promise<TurnPlan> {
  // SA4E-445 Vòng 2.5: record user request language before the LLM runs.
  noteCoordinatorLanguage(tabId, args.chatInput);
  const maxContinues = resolveMaxContinues();
  // SA4E-445 (live session 01a2aea7): the LLM Coordinator ALWAYS owns the
  // workflow decision — NO pre-turn auto-delegation hijacking. The only summary
  // honoured is one EXPLICITLY preserved by an overflow retry (8.4.1 Mục 5).
  // Otherwise the raw chatInput (+ the Vietnamese report-language line) goes
  // straight to the Coordinator LLM, which decides whether to work directly or
  // call peer_spawn_parallel / peer_send with its own real brief.
  const autoDelegation = args.preservedAutoDelegation;
  const langLine = !autoDelegation ? coordinatorLanguageLine(tabId) : undefined;
  const effectivePrompt = autoDelegation
    ? `${args.chatInput}\n\n${autoDelegation}`
    : (langLine ? `${args.chatInput}\n\n${langLine}` : args.chatInput);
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
    abortActiveSession: () => { void import('../session-host/registry.js').then(m => m.abortSessionHost(ctx.workspaceRoot, tabId)).catch((e) => { console.debug(`[turn-loop] abortSessionHost failed (non-fatal): ${e}`); }); },
    sessionId: tabId,
    workspaceRoot: ctx.workspaceRoot,
    nCtx,
    // SA4E-454: read user override of thinking ceiling once per turn.
    thinkingCapChars: harnessThinkingCapOverride(),
    originalTask: args.chatInput,
    compactionLlm: ctx.llmProvider,
    ...(ctx.drainPendingSteers ? { drainPendingSteers: ctx.drainPendingSteers } : {}),
  };
}

/** Run the bounded stream loop (the tool gate is reopened right after). */
export async function runTurnLoop(ctx: SessionTurnCtx, args: SessionTurnArgs, host: SessionHost, tabId: string, plan: TurnPlan): Promise<StreamLoopOutcome<SessionTurnResult>> {
  const unbindAbort = bindHostAbort(ctx, args);
  try {
    return await runStreamLoopTurn<SessionTurnResult>(turnLoopInput(ctx, args, host, tabId, plan));
  } finally {
    unbindAbort();
    // SA4E-445 X7: always reopen the tool gate after the synthesis turn.
    if (plan.autoDelegation) host.setCoordinatorGate?.(false);
  }
}
