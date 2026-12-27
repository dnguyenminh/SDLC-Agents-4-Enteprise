/**
 * SA4E-445 X8/BB1 — the CONTINUATION context of a thinking-cap trip.
 *
 * (Split out of session-turn-stream-loop.ts — one concern per file.)
 *
 * LIVE EVIDENCE (session `75098fd8`, 2026-11-30): after the thinking cap the
 * coordinator's context collapsed to 396 tokens, it forgot the 16 KB ids of
 * its own session and invented `#651277, #651291, #651300, …` — then burned
 * 12 `worker_findings_recall` calls chasing ids that never existed.
 *
 * The GROUNDED anchor (the real session date + the VALID KB ids + the
 * ACCEPTED findings + verified files + reply language) travels with every
 * continuation prompt.
 */
import { getAgentRuns } from '../peer/agent-runs.js';
import { recallCallCount, recallCallLimit } from '../peer/recall-budget.js';
import { compactSessionFindingsAnchor } from '../session-host/session-findings-anchor.js';
import type { ThinkingContinuationCtx } from './thinking-budget-cap.js';
import type { StreamLoopTurnInput } from './session-turn-types.js';

/** The continuation context (coordinator + recall budget state + the anchor). */
export function thinkingContinuationCtx<T extends { text?: string }>(input: StreamLoopTurnInput<T>): ThinkingContinuationCtx {
  const sessionId = input.sessionId ?? '';
  const isCoordinator = !!sessionId && getAgentRuns().list({ parentTabId: sessionId }).length > 0;
  const recallExhausted = !!sessionId && recallCallCount(sessionId) >= recallCallLimit();
  // SA4E-445 BB1: the GROUNDED anchor (the real session date + the VALID KB
  // ids + the ACCEPTED findings + verified files + reply language) — the
  // coordinator must never invent an id.
  const groundedFindings = sessionId && input.workspaceRoot
    ? compactSessionFindingsAnchor(sessionId, input.workspaceRoot, [], undefined)
    : undefined;
  return { isCoordinator, recallExhausted, groundedFindings };
}
