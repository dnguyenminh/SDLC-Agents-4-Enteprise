/**
 * SA4E-445 BB3 — the DETERMINISTIC coordinator recovery.
 *
 * LIVE EVIDENCE (session `75098fd8`, UI #78): the coordinator hit the thinking
 * cap, the loop stopped with a half sentence ("Those recalled IDs were
 * backend/pega, not the frontend bugs…") and the UI NEVER received a final
 * report — the user waited 32 minutes for nothing.
 *
 * When the coordinator stops because of the thinking cap, the HOST builds the
 * report from the REAL session data (`verified-findings.json` + the findings
 * index): no extra LLM call, no fabrication, always a complete answer.
 */
import * as crypto from 'node:crypto';
import { getAgentRuns } from '../peer/agent-runs.js';
import { buildFallbackCoordinatorReport } from '../session-host/fallback-coordinator-report.js';
import { persistDeliveredReport } from '../session-host/delivered-report-store.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';
import type { StreamLoopTurnInput, StreamLoopOutcome } from './session-turn-types.js';

/** The state the deterministic recovery needs from the interrupted turn. */
export interface CoordinatorFallbackState<T> {
  /** The node the events are emitted on. */
  nodeId: string;
  /** The stream id of the INTERRUPTED turn (it must be closed). */
  streamId?: string;
  /** The start timestamp of the interrupted turn (the duration of the close). */
  turnStart?: number;
  /** The last result of the interrupted turn (the report is built on top). */
  lastRes?: T;
  /** The continuation prompts so far (the outcome carries them). */
  continuationPrompts: string[];
  /** The loop kinds so far (the outcome carries them). */
  loopKinds: StreamLoopKind[];
  /** The batch index of the interrupted turn. */
  batchIndex: number;
  /** The thinking chars of the interrupted turn. */
  lastThinkingChars: number;
}

/** The deterministic fallback report of a coordinator (undefined when there is no data). */
export async function coordinatorFallbackReport<T extends { text?: string }>(input: StreamLoopTurnInput<T>): Promise<string | undefined> {
  const { sessionId, workspaceRoot } = input;
  if (!sessionId || !workspaceRoot) return undefined;
  if (getAgentRuns().list({ parentTabId: sessionId }).length === 0) return undefined;
  return await buildFallbackCoordinatorReport(workspaceRoot, sessionId, input.originalTask);
}

/** Close the interrupted stream + emit the deterministic report (the answer). */
function emitFallbackReport(input: StreamLoopTurnInput<unknown>, state: CoordinatorFallbackState<unknown>, report: string): string {
  // SA4E-445 BB3: the interrupted stream MUST be closed first — the UI waits
  // for the `complete` event of the original stream, otherwise the bubble
  // hangs forever (the "no final report" symptom of session `75098fd8`).
  if (state.streamId) {
    const elapsed = state.turnStart ? Date.now() - state.turnStart : 0;
    input.streamHandler.emitComplete(state.nodeId, elapsed, state.streamId);
  }
  const streamId = crypto.randomUUID();
  input.streamHandler.emitToken(state.nodeId, report, streamId);
  // SA4E-445 PHẦN 11 (EE3) — THE STREAM IS CLOSED BY THE CALLER:
  //   the old code closed the NEW stream here AND the adapter closed the
  //   same `streamId` again (`adapter-session-turns.ts` → `emitComplete` with
  //   `finalStreamId`) ⇒ TWO `complete` events on ONE stream, the first one
  //   with NO final text (the webview rendered "Node pi completed in 0ms").
  return streamId;
}

/** Emit the deterministic fallback report as the FINAL answer of the turn. */
export async function recoverWithFallbackReport<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>,
  state: CoordinatorFallbackState<T>,
): Promise<StreamLoopOutcome<T> | null> {
  const report = await coordinatorFallbackReport(input);
  if (!report) return null;
  const streamId = emitFallbackReport(input, state as CoordinatorFallbackState<unknown>, report);
  // SA4E-445 Lane B: the delivered report is persisted (the Round-0 meter
  // must be able to PROVE that the user received it).
  persistDeliveredReport(input.workspaceRoot, input.sessionId, report);
  const res = { ...(state.lastRes ?? {}), text: report, finalStepText: report } as unknown as T;
  return {
    kind: 'done',
    res,
    sawToken: true,
    finalStreamId: streamId,
    continuationPrompts: state.continuationPrompts,
    loopKinds: state.loopKinds,
    batchCount: state.batchIndex,
    thinkingChars: state.lastThinkingChars,
  };
}
