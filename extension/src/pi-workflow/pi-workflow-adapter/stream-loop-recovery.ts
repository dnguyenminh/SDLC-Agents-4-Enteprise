/**
 * SA4E-445 PHẦN 11 (EE10) — the RECOVERY exit of the bounded stream-loop.
 *
 * (Split out of session-turn-stream-loop.ts — one concern per file.)
 *
 * When the loop ends WITHOUT a report (the guard tripped, the thinking cap
 * fired, the context ran out), the turn goes through the interrupted-turn
 * recovery. If the recovery cannot answer either, the deterministic report
 * is emitted — the coordinator NEVER leaves the user without an answer.
 *
 * SA4E-445 KK2: the recovery ALWAYS answers with the REAL aggregate report
 * (`worker-findings-index.json` + `verified-findings.json`). UAT `da53d44b`
 * showed the opposite: the coordinator died at its 2nd thinking cap
 * (`[23]` 4.008c, `stop=aborted`) and the tab ended with NO final report
 * after 40 minutes of wall-clock. The deterministic report of
 * `coordinator-fallback-recovery.ts` is gated on the agent-run registry; the
 * aggregate path below reads the two REAL ledgers on disk directly, so a tab
 * can never end silently at `stop=aborted`.
 */
import * as crypto from 'node:crypto';
import { maybeRecoverInterruptedTurn } from './interrupted-turn-summary.js';
import { emitExhaustedNotice } from './thinking-budget-cap.js';
import { buildFallbackCoordinatorReport } from '../session-host/fallback-coordinator-report.js';
import { persistDeliveredReport } from '../session-host/delivered-report-store.js';
import type { StreamLoopTurnInput, StreamLoopOutcome } from './session-turn-types.js';
import type { StreamLoopState } from './stream-loop-turn-state.js';

/** The recovery state of the interrupted turn (what the recovery reads). */
function recoveryState<T extends { text?: string }>(state: StreamLoopState<T>) {
  return {
    nodeId: state.nodeId,
    streamId: state.streamId,
    turnStart: state.turnStart,
    totalToolCalls: state.totalToolCalls,
    batchIndex: state.batchIndex,
    lastSawToken: state.lastSawToken,
    lastRes: state.lastRes,
    lastThinkingChars: state.lastThinkingChars,
    continuationPrompts: state.continuationPrompts,
    loopKinds: state.loopKinds,
    guardTripped: state.guard.isTripped(),
    lastLoopReason: state.lastLoopReason,
  };
}

/** The final outcome of the loop (the deterministic report). */
function exhaustedOutcome<T extends { text?: string }>(state: StreamLoopState<T>): StreamLoopOutcome<T> {
  return {
    kind: 'done',
    res: state.lastRes,
    sawToken: state.lastSawToken,
    finalStreamId: state.streamId,
    continuationPrompts: state.continuationPrompts,
    loopKinds: state.loopKinds,
    batchCount: state.batchIndex,
    thinkingChars: state.lastThinkingChars,
  };
}

/** The aggregate report of the REAL ledgers (index + verified findings). */
async function aggregateReport<T extends { text?: string }>(input: StreamLoopTurnInput<T>): Promise<string | undefined> {
  const { sessionId, workspaceRoot } = input;
  if (!sessionId || !workspaceRoot) return undefined;
  return await buildFallbackCoordinatorReport(workspaceRoot, sessionId, input.originalTask);
}

/** The interrupted turn already produced a REAL answer (nothing to aggregate). */
function hasFinalText<T extends { text?: string }>(state: StreamLoopState<T>): boolean {
  return (state.lastRes?.text ?? '').trim().length > 0;
}

/** Close the interrupted stream BEFORE the new one (the UI waits for `complete`). */
function closeInterruptedStream<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>,
): void {
  if (!state.streamId) return;
  const elapsed = state.turnStart ? Date.now() - state.turnStart : 0;
  input.streamHandler.emitComplete(state.nodeId, elapsed, state.streamId);
}

/** Emit the aggregate report as the FINAL answer of the turn (KK2). */
function emitAggregateReport<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>, report: string,
): StreamLoopOutcome<T> {
  // The interrupted stream MUST be closed first (the UI waits for its
  // `complete` event, otherwise the bubble hangs forever).
  closeInterruptedStream(input, state);
  const streamId = crypto.randomUUID();
  input.streamHandler.emitToken(state.nodeId, report, streamId);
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

/** The exit of the loop (the recovery path + the deterministic report). */
export async function finishLoop<T extends { text?: string }>(
  input: StreamLoopTurnInput<T>, state: StreamLoopState<T>,
): Promise<StreamLoopOutcome<T>> {
  const recovered = await maybeRecoverInterruptedTurn(input, recoveryState(state));
  if (recovered) return recovered;
  // SA4E-445 KK2: no recovery ⇒ the REAL aggregate report answers anyway
  // (the tab MUST NOT end silently at `stop=aborted`).
  const report = await aggregateReport(input);
  if (report && !hasFinalText(state)) return emitAggregateReport(input, state, report);
  emitExhaustedNotice(
    input.streamHandler, state.nodeId, state.loopKinds[state.loopKinds.length - 1], state.lastLoopReason, input.nCtx,
  );
  return exhaustedOutcome(state);
}
