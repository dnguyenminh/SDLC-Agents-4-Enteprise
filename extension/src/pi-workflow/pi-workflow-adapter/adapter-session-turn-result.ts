/**
 * SA4E-445 — the RESULT of ONE session turn (the final text + the history).
 *
 * The final text always reaches the webview through `emitComplete` — even
 * when `sawToken` is true (the streamed tokens are raw). The turn is also
 * mirrored into the lightweight store so the context meter stays honest.
 */
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { SessionTurnResult } from '../session-host/types.js';
import { getExtensionVersion } from '../pi-provider-config-bridge.js';
import { debugLog } from '../../debug-logger';
import type { DoneOutcome, SessionTurnArgs, SessionTurnCtx } from './adapter-session-turn-types.js';
import { runHooksForEvent } from '../hooks/code-intel-hook-runner';

/** Emit the final text + close the stream bubble. */
export function emitFinalText(ctx: SessionTurnCtx, res: SessionTurnResult | undefined, sawToken: boolean, finalStreamId: string, turnStart: number, finalText: string): void {
  const finalTextForUi = res?.finalStepText && res.finalStepText.trim().length > 0 ? res.finalStepText : finalText;
  if (!sawToken && finalText.length > 0) ctx.streamHandler.emitToken('pi', finalText, finalStreamId);
  ctx.streamHandler.emitComplete('pi', Date.now() - turnStart, finalStreamId, res?.stopReason, finalTextForUi);
}

/** Mirror the turn into the lightweight store (context usage + coherence). */
export function mirrorTurnHistory(ctx: SessionTurnCtx, args: SessionTurnArgs, state: PipelineState, continuationPrompts: string[], finalText: string): void {
  const history = [...(ctx.store.getHistory(args.originTabId) || state.chatHistory || [])];
  history.push({ role: 'user', content: args.chatInput } as never);
  for (const cp of continuationPrompts) history.push({ role: 'user', content: cp } as never);
  if (finalText) history.push({ role: 'assistant', content: finalText } as never);
  ctx.store.setHistory(history as never, args.originTabId);
  ctx.store.save(args.ticketKey, { ...state, chatHistory: history } as PipelineState);
}

/** Log the session turn (debug). */
export function logSessionTurn(ctx: SessionTurnCtx, res: SessionTurnResult, finalText: string, outcome: DoneOutcome): void {
  debugLog(`[Chat] turn via=session ext=${getExtensionVersion()} workspace=${ctx.workspaceRoot} file=${res.sessionFile} tools=${res.toolCalls.length} text=${finalText.length}ch loops=${outcome.loopKinds.length}`);
}

/** Fire agentStop hooks after the turn completes (fire-and-forget, fail-open). */
export async function fireAgentStopHooks(ctx: SessionTurnCtx): Promise<void> {
  try {
    await runHooksForEvent('agentStop', {
      workspaceRoot: ctx.workspaceRoot,
      onAskAgent: async (hook, prompt) => {
        debugLog(`[Hooks] agentStop → ${hook.name}: would ask agent with prompt (${prompt.length} chars)`);
        // The actual agent invocation is handled by the caller's LLM pipeline;
        // here we just log that the hook fired. Full integration would
        // queue this for the next turn or background processing.
      },
    });
  } catch { /* fail-open */ }
}
