/**
 * SA4E-445 — the RESULT of ONE session turn (the final text + the history).
 *
 * The final text always reaches the webview through `emitComplete` — even
 * when `sawToken` is true (the streamed tokens are raw). The turn is also
 * mirrored into the lightweight store so the context meter stays honest.
 *
 * SA4E-445 fix #7: disk cross-check for file paths and line counts in final reports.
 */
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { SessionTurnResult } from '../session-host/types.js';
import { getExtensionVersion } from '../pi-provider-config-bridge.js';
import { debugLog } from '../../debug-logger';
import type { DoneOutcome, SessionTurnArgs, SessionTurnCtx } from './adapter-session-turn-types.js';
import { runHooksForEvent } from '../hooks/code-intel-hook-runner';
import { crossValidateWithTempKb } from '../session-host/temp-kb-validator.js';
import { crossCheckAndAnnotate } from './disk-cross-check.js';

/**
 * SA4E-454: reconcile the main session's final answer against any offloaded
 * Temp-KB entries saved during compaction (reuses the worker validator).
 * Appends the reconciliation block only when Temp-KB holds offloaded entries
 * that were compacted out of the active window and either recovered findings
 * or flagged dead-ends were detected (keeps clean turns uncluttered).
 */
export function reconcileWithTempKb(
  ctx: SessionTurnCtx,
  tabId: string,
  finalText: string,
): string {
  if (!tabId || !finalText.trim()) return finalText;
  try {
    const v = crossValidateWithTempKb(tabId, finalText, ctx.workspaceRoot);
    if (v.totalTempKbEntries === 0) return finalText;
    debugLog(`[TempKB] main-turn cross-validate: entries=${v.totalTempKbEntries}, confirmed=${v.confirmedRefs.length}, recovered=${v.recoveredFindings.length}, deadEnds=${v.flaggedDeadEnds.length}`);
    if (v.recoveredFindings.length === 0 && v.flaggedDeadEnds.length === 0) return finalText;
    return `${finalText}\n\n---\n${v.validationBlock}`;
  } catch {
    return finalText; // fail-open — never break turn completion
  }
}

/** Emit the final text + close the stream bubble. `tabId` = the turn's own tab (never shared handler state). */
export function emitFinalText(ctx: SessionTurnCtx, res: SessionTurnResult | undefined, sawToken: boolean, finalStreamId: string, turnStart: number, finalText: string, tabId: string): void {
  const baseText = res?.finalStepText && res.finalStepText.trim().length > 0 ? res.finalStepText : finalText;
  let finalTextForUi = reconcileWithTempKb(ctx, tabId, baseText);
  // SA4E-445 fix #7: disk cross-check for file paths and line counts
  finalTextForUi = crossCheckAndAnnotate(ctx.workspaceRoot, finalTextForUi);
  if (!sawToken && finalTextForUi.length > 0) ctx.streamHandler.emitToken('pi', finalTextForUi, finalStreamId);
  else if (sawToken && finalTextForUi.length > baseText.length) {
    ctx.streamHandler.emitToken('pi', finalTextForUi.slice(baseText.length), finalStreamId);
  }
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
    await runHooksForEvent('agentStop', { workspaceRoot: ctx.workspaceRoot });
  } catch { /* fail-open */ }
}
