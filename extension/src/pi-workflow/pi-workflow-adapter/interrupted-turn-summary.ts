/**
 * InterruptedTurnSummary — Autonomous fallback summary and retry mechanism
 * when a turn stops mid-way (thinking budget exceeded, loop exhausted, or
 * textless completion after tool executions).
 *
 * Gathers accumulated findings from SessionEvidenceStore and tool activity,
 * prompts the model for an authoritative synthesis, and ensures the user
 * receives a coherent final report instead of an empty turn.
 */
import * as crypto from 'node:crypto';
import type { StreamHandler } from '../../mcp/stream-handler.js';
import { getOrCreateEvidenceStore } from '../session-host/session-evidence-store.js';
import {
  buildInterruptedFallbackMarkdown,
  buildInterruptedSummaryNoticeText,
  buildInterruptedSummaryPrompt,
} from './interrupted-summary-prompt.js';
import { createTimeoutRace, type StreamLoopTurnInput, type StreamLoopOutcome } from './session-turn-types.js';
import { isTrippedResult, type TripResultLike } from '../turn-trip.js';
import { recoverWithFallbackReport } from './coordinator-fallback-recovery.js';
import { recoveryDecision, type InterruptedRecoveryState } from './interrupted-recovery-decision.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';

export type { InterruptedRecoveryState } from './interrupted-recovery-decision.js';
export {
  buildInterruptedFallbackMarkdown,
  buildInterruptedSummaryNoticeText,
  buildInterruptedSummaryPrompt,
} from './interrupted-summary-prompt.js';

export interface InterruptedSummaryOptions {
  nodeId: string;
  streamId: string;
  turnStart: number;
  totalToolCalls: number;
}

export interface InterruptedSummaryResult<T> {
  res: T;
  sawToken: boolean;
  finalStreamId: string;
  promptText: string;
}

/** Check if this turn or session accumulated meaningful work/evidence worth summarizing. */
export function hasSubstantiveTurnWork(
  totalToolCalls: number,
  batchIndex: number,
  sessionId?: string,
  workspaceRoot?: string
): boolean {
  if (totalToolCalls > 0 || batchIndex > 0) return true;
  if (!sessionId) return false;
  const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
  return store.getEvidence().length > 0;
}

export function emitInterruptedSummaryNotice(handler: StreamHandler, nodeId: string): void {
  const streamId = crypto.randomUUID() + '-interrupted-summary-notice';
  handler.emitToken(nodeId, buildInterruptedSummaryNoticeText(), streamId);
  handler.emitComplete(nodeId, 0, streamId);
}

function resolveSummaryResult<T extends { text?: string }>(
  res: T | undefined,
  sawToken: boolean,
  streamId: string,
  promptText: string,
  input: StreamLoopTurnInput<T>,
  opts: InterruptedSummaryOptions
): InterruptedSummaryResult<T> {
  const text = typeof res?.text === 'string' ? res.text.trim() : '';
  // SA4E-445 S2: structured trip marker, never the ⚠️ text prefix.
  const isTripWarning = isTrippedResult(res as TripResultLike | undefined);
  if (sawToken && text.length > 0 && !isTripWarning) {
    return { res: res as T, sawToken: true, finalStreamId: streamId, promptText };
  }
  const store = input.sessionId ? getOrCreateEvidenceStore(input.sessionId, input.workspaceRoot) : undefined;
  const records = store ? store.getEvidence() : [];
  const fallback = buildInterruptedFallbackMarkdown(records.length, opts.totalToolCalls, records);
  input.streamHandler.emitToken(opts.nodeId, fallback, streamId);
  return {
    res: { ...(res || {}), text: fallback } as unknown as T,
    sawToken: true,
    finalStreamId: streamId,
    promptText,
  };
}

/** The result of the summary model call (the recovery stream). */
interface SummaryCallResult<T> {
  res: T | undefined;
  sawToken: boolean;
}

/**
 * Run the summary model call (a hung provider must not hang the recovery).
 *
 * SA4E-445 Vòng 6.1 (B1): the recovery summary runs WITHOUT the reasoning
 * channel (`disableThinking: true`) — the turn was cut by the thinking cap,
 * so the model must write the report directly. The tools are NOT locked (the
 * summary may still read the evidence).
 */
async function runSummaryModelCall<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, nodeId: string, promptText: string, recoveryStreamId: string,
): Promise<SummaryCallResult<T>> {
  let sawToken = false;
  const onToken = (token: string): void => {
    sawToken = true;
    input.streamHandler.emitToken(nodeId, token, recoveryStreamId);
  };
  const onThinking = (thinking: string): void => {
    input.streamHandler.emitThinking(nodeId, thinking, recoveryStreamId);
  };
  try {
    const res = (await createTimeoutRace(
      input.promptTurn(promptText, onToken, () => undefined, onThinking, { disableThinking: true }), input.timeoutMs,
    )) as T;
    return { res, sawToken };
  } catch (err) {
    // SA4E-445 S2-F3: a timeout aborts the session; any other error falls
    // through to the deterministic fallback markdown.
    if ((err as Error)?.message?.startsWith('PI_SESSION_TIMEOUT')) input.abortActiveSession();
    return { res: undefined, sawToken };
  }
}

export async function attemptInterruptedTurnSummary<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  opts: InterruptedSummaryOptions
): Promise<InterruptedSummaryResult<T>> {
  const recoveryStreamId = crypto.randomUUID();
  input.streamHandler.emitComplete(opts.nodeId, Date.now() - opts.turnStart, opts.streamId);
  emitInterruptedSummaryNotice(input.streamHandler, opts.nodeId);
  const promptText = buildInterruptedSummaryPrompt(input.sessionId, input.workspaceRoot, opts.totalToolCalls, input.originalTask);
  const call = await runSummaryModelCall(input, opts.nodeId, promptText, recoveryStreamId);
  return resolveSummaryResult(call.res, call.sawToken, recoveryStreamId, promptText, input, opts);
}

/** The EVIDENCE summary path of the recovery (the LLM synthesis). */
async function recoverWithEvidenceSummary<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: InterruptedRecoveryState<T>,
): Promise<StreamLoopOutcome<T> | null> {
  if (!hasSubstantiveTurnWork(state.totalToolCalls, state.batchIndex, input.sessionId, input.workspaceRoot)) {
    return null;
  }
  const summary = await attemptInterruptedTurnSummary(input, {
    nodeId: state.nodeId,
    streamId: state.streamId,
    turnStart: state.turnStart,
    totalToolCalls: state.totalToolCalls,
  });
  state.continuationPrompts.push(summary.promptText);
  return {
    kind: 'done',
    res: summary.res,
    sawToken: summary.sawToken,
    finalStreamId: summary.finalStreamId,
    continuationPrompts: state.continuationPrompts,
    loopKinds: state.loopKinds,
    batchCount: state.batchIndex,
    thinkingChars: state.lastThinkingChars,
  };
}

export async function maybeRecoverInterruptedTurn<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: InterruptedRecoveryState<T>
): Promise<StreamLoopOutcome<T> | null> {
  // SA4E-445 S2/BB3: a turn that ended UNFINISHED (trip / thinking cap /
  // pure narration) is NOT a final answer — the recovery MUST run. The old
  // code returned `null` for a half sentence ("Let me recall the correct
  // IDs…") and the user got no report at all (session `75098fd8`, UI #78).
  const decision = recoveryDecision(state);
  if (decision === 'final') return null;
  // SA4E-445 BB3: the coordinator gets the DETERMINISTIC report (no LLM call,
  // no fabrication) — it always answers, even in the worst case.
  if (decision === 'fallback-report') {
    const fallback = await recoverWithFallbackReport(input, state);
    if (fallback) return fallback;
  }
  return await recoverWithEvidenceSummary(input, state);
}

