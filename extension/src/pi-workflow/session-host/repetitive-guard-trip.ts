/**
 * SA4E-445 — the TRIP of the repetitive tool-call guard (the circuit breaker).
 *
 * The trip stops the turn: the stop flag goes up, the model gets the
 * corrective message and the host aborts the session.
 *
 * (Split out of repetitive-tool-call-guard.ts — one concern per file.)
 */
import { logger } from '../../logger.js';
import { requestSessionAbort } from './session-abort.js';
import { classifyTripReason, isCheckpointTripMessage, type TurnTripReason } from '../turn-trip.js';
import { notifyRepetitiveTrip } from './repetitive-tool-call-detector.js';
import { notifyCheckpointTrip } from './repetitive-guard-checkpoint.js';
import { recordBatchCheckpointEvidence } from './dynamic-tool-budget.js';
import type { GuardContext } from './repetitive-guard-context.js';

/** Record the CHECKPOINT evidence (a budget trip is NOT a failure). */
function applyCheckpointTrip(ctx: GuardContext, reason: TurnTripReason): void {
  const s = ctx.state;
  s.batchBudgetReached = true;
  recordBatchCheckpointEvidence(ctx.sessionId, ctx.workspaceRoot, {
    tripMessage: s.tripMessage,
    totalCalls: s.totalToolCallsInTurn,
    usedTokens: s.usedTokens,
    tripReason: reason,
    digest: ctx.digest.snapshot(),
  });
}

/** Stop the worker and report the trip (the message reaches the model). */
export function tripGuard(ctx: GuardContext, toolName: string, customMessage?: string): void {
  const s = ctx.state;
  s.tripped = true;
  s.tripMessage = customMessage ??
    `Turn aborted by Circuit Breaker: Model repeated failing tool call '${toolName}' with identical arguments. Aborting turn to prevent doom loop.`;
  // SA4E-445 FIX (UAT 2026-11-30): a BUDGET trip is a CHECKPOINT, a doom loop
  // is a FAILURE — the two used to share ONE notification path, so the 70%
  // checkpoint was painted RED as a `circuit-breaker` failure.
  const checkpoint = isCheckpointTripMessage(customMessage);
  // The UI carries the CANONICAL reason (`TOKEN_HEADROOM_REACHED` /
  // `TOOL_BUDGET_REACHED`) — the full trip message is a MODEL directive.
  const reason = classifyTripReason(customMessage);
  if (checkpoint) applyCheckpointTrip(ctx, reason);
  else s.doomLoop = true;
  logger.warn(
    `[SessionHost] guard ${checkpoint ? 'checkpoint' : 'circuit breaker'} tripped (${toolName}) — aborting turn.`,
  );
  if (checkpoint) notifyCheckpointTrip(ctx.hooks, reason);
  else notifyRepetitiveTrip(ctx.hooks, toolName, s.tripMessage);
  requestSessionAbort(ctx.session);
}
