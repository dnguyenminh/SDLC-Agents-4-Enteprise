/**
 * SA4E-445 — the DOOM-LOOP detection of the repetitive tool-call guard: the
 * identical `(tool,args)` call, the same tool with different args, the
 * ping-pong cycle and the failure CLASS (split out of the guard, one concern
 * per file).
 */
import { recordToolResult, saveLedger, type LedgerEntry } from '../peer/evidence-ledger.js';
import { REPETITIVE_TOOL_FAILURE_CLASS_MESSAGE, classifyFailure, resultToText } from './failure-class-tracker.js';
import {
  FAILURE_LOOP_EXEMPT_TOOLS, detectPingPongCycle, isDeniedToolResult,
  isToolFailureResult, isTruncationError, serializeArgs,
} from './repetitive-tool-call-detector.js';
import { checkEmptySearches } from './repetitive-guard-search.js';
import { tripOnRepeatedRead } from './repetitive-guard-reads.js';
import { resetFailureStreaks } from './repetitive-guard-state.js';
import type { GuardContext } from './repetitive-guard-context.js';

/** The message of the identical-args loop trip. */
export const REPETITIVE_TOOL_LOOP_MESSAGE =
  'REPETITIVE_TOOL_LOOP: You are cycling through the same tool calls without progress. STOP searching for these patterns and switch to running compiler/test diagnostics or inspecting real source code.';

/**
 * SA4E-445 S4 — per-tool failure loop (different arguments, same failing tool);
 * distinct from REPETITIVE_TOOL_LOOP_MESSAGE so the model gets the right fix.
 */
export const REPETITIVE_TOOL_FAILURE_MESSAGE =
  'REPETITIVE_TOOL_FAILURE: The same tool keeps failing (different arguments, same tool). STOP retrying it — fix the root cause or switch approach: inspect real source code or run diagnostics instead.';

/** Record the tool result in the evidence ledger (the turn records evidence). */
function recordEvidenceResult(ctx: GuardContext, e: Record<string, unknown>, toolName: string, args: unknown, failed: boolean): void {
  if (!ctx.ledger) return;
  const argsObj = (args && typeof args === 'object') ? args as Record<string, unknown> : {} as Record<string, unknown>;
  const eventObj = {
    phase: 'end' as const,
    id: String(e.toolCallId ?? ''),
    name: toolName,
    args: argsObj,
    result: resultToText(e.result),
    isError: failed,
  };
  recordToolResult(ctx.ledger, eventObj as never, ctx.workspaceRoot ?? '');
  saveLedger(ctx.ledger);
}

/** The same call with the same arguments keeps failing. */
function handleFailingCall(ctx: GuardContext, callKey: string, toolName: string): void {
  const s = ctx.state;
  s.consecutiveSuccesses = 0;
  s.consecutive = s.lastFailedKey === callKey ? s.consecutive + 1 : 1;
  s.lastFailedKey = callKey;
  const count = (s.failedCounts.get(callKey) ?? 0) + 1;
  s.failedCounts.set(callKey, count);
  if (s.consecutive >= 3 || count >= 3) ctx.trip(toolName);
}

/**
 * SA4E-445 S4 — per-TOOL failure loop. Counts failures by tool NAME (not the
 * exact `(name,args)` tuple): a model retrying `sandbox_exec` with a slightly
 * different command each time is the same doom loop. Denied results count as
 * failures even when they carry no `isError` flag.
 */
function handleToolFailure(ctx: GuardContext, toolName: string): void {
  const s = ctx.state;
  s.consecutiveFailures = s.lastFailedTool === toolName ? s.consecutiveFailures + 1 : 1;
  s.lastFailedTool = toolName;
  const count = (s.toolFailCounts.get(toolName) ?? 0) + 1;
  s.toolFailCounts.set(toolName, count);
  if (s.consecutiveFailures >= 3 || count >= 3) ctx.trip(toolName, REPETITIVE_TOOL_FAILURE_MESSAGE);
}

/** A tool result that is a FAILURE even without the `isError` flag. */
function isToolFailed(e: Record<string, unknown>, isError: boolean): boolean {
  return isError || isDeniedToolResult(e.result) || isToolFailureResult(e.result);
}

/**
 * dot 8.6 Muc 3 — a HARNESS-POLICY denial (the coordinator gate / a tool_call
 * policy hook): the harness refused the call BEFORE it ran. Live `01a280f3`:
 * 3 parallel `read_code_block` gate-blocks in 1 ms killed the coordinator.
 *
 * `isDeniedToolResult` is deliberately NOT a policy signal: those denials
 * (sandbox `EXECUTABLE_NOT_ALLOWED`, permission refused…) happen in the WORLD
 * — retrying them IS a doom loop and every attempt still counts (the S4
 * contract). Only the harness's own refusals are deduped per turn.
 */
function isPolicyDenialResult(result: unknown): boolean {
  const text = resultToText(result);
  return text.includes('Coordinator gate closed') || text.includes('blocked at tool_call');
}

/** TRUE when the denial was ALREADY counted in this assistant turn (a parallel batch) — only the FIRST counts. */
function skipRepeatedPolicyFailure(ctx: GuardContext, toolName: string): boolean {
  const s = ctx.state;
  if (s.lastPolicyFailTurnByTool.get(toolName) === s.assistantTurnSeq) return true;
  s.lastPolicyFailTurnByTool.set(toolName, s.assistantTurnSeq);
  return false;
}

/** The failure CLASS of the tool result (same class, any args). */
function tripOnFailureClass(
  ctx: GuardContext, toolName: string, e: Record<string, unknown>, failed: boolean,
): boolean {
  const cv = ctx.classTracker.observe(toolName, failed, resultToText(e.result));
  if (!cv.trip) return false;
  ctx.trip(toolName, REPETITIVE_TOOL_FAILURE_CLASS_MESSAGE(cv.failureClass!, cv.count));
  return true;
}

/** SA4E-411 (12-Factor P1-2) — fold one tool failure into the error ledger. */
function recordLedgerFailure(ctx: GuardContext, toolName: string, text: string): void {
  ctx.classTracker.ledger.recordFailure(toolName, classifyFailure(toolName, text), text);
}

/** Count a failed call (identical-args + per-tool), honouring the exempt set. */
function countFailure(ctx: GuardContext, callKey: string, toolName: string): void {
  handleFailingCall(ctx, callKey, toolName);
  if (!FAILURE_LOOP_EXEMPT_TOOLS.has(toolName)) handleToolFailure(ctx, toolName);
}

/** Check if a tool result indicates a repeated-read doom loop. */
function checkRepeatedReadDoomLoop(
  ctx: GuardContext, toolName: string, args: unknown, failed: boolean,
  priorEntries?: readonly LedgerEntry[],
): boolean {
  return tripOnRepeatedRead(ctx, toolName, args, failed, priorEntries);
}

/** Check for early-return conditions (truncation, write/edit success). */
function checkEarlyReturns(
  ctx: GuardContext, isError: boolean, toolName: string, e: Record<string, unknown>,
): boolean {
  if (isError && isTruncationError(e.result)) return true;
  if (!isError && (toolName === 'write' || toolName === 'edit')) {
    resetFailureStreaks(ctx.state, ctx.classTracker);
    return true;
  }
  return false;
}

/** Update history and check for ping-pong cycle. */
function updateHistoryAndCheckPingPong(
  ctx: GuardContext, callKey: string, toolName: string,
): boolean {
  ctx.state.history.push(callKey);
  if (ctx.state.history.length > 10) ctx.state.history.shift();
  if (detectPingPongCycle(ctx.state.history)) {
    ctx.trip(toolName, REPETITIVE_TOOL_LOOP_MESSAGE);
    return true;
  }
  return false;
}

/** Count the failure (or reset the streaks after a success). */
function countOutcome(
  ctx: GuardContext, callKey: string, toolName: string, failed: boolean, text: string,
): void {
  const s = ctx.state;
  if (failed) { recordLedgerFailure(ctx, toolName, text); countFailure(ctx, callKey, toolName); return; }
  ctx.classTracker.ledger.resolve(toolName);
  s.lastFailedKey = null;
  s.consecutive = 0;
  s.lastFailedTool = null;
  s.consecutiveFailures = 0;
  // SA4E-445 V6: a successful tool call resets ALL tool failure counts, not
  // just the one that succeeded. Otherwise 3 FILE_NOT_FOUND on different files
  // (with grep successes in between) triggers a false REPETITIVE_TOOL_FAILURE.
  s.toolFailCounts.clear();
  if (++s.consecutiveSuccesses >= 4) s.failedCounts.clear();
}

/** Handle one tool_execution_end event (the doom-loop detection). */
export function handleToolEnd(
  ctx: GuardContext, e: Record<string, unknown>, toolName: string, args: unknown,
  priorEntries?: readonly LedgerEntry[],
): void {
  const isError = Boolean(e.isError);
  if (checkEarlyReturns(ctx, isError, toolName, e)) return;
  // dot 8.6 Muc 3: a POLICY denial is a FAILURE even without the isError flag
  // (the gate reason text carries no DENIED marker the detector knows).
  const denied = isPolicyDenialResult(e.result);
  const failed = isToolFailed(e, isError) || denied;
  if (checkRepeatedReadDoomLoop(ctx, toolName, args, failed, priorEntries)) return;
  // dot 8.6 Muc 3: the 2nd..n-th POLICY denial of the SAME tool in the SAME
  // assistant turn is one event, not a doom loop — record the evidence and
  // stop (no failure counting, no history → no ping-pong false trip either).
  if (denied && skipRepeatedPolicyFailure(ctx, toolName)) {
    recordEvidenceResult(ctx, e, toolName, args, failed);
    return;
  }
  const callKey = `${toolName}:::${serializeArgs(args)}`;
  recordEvidenceResult(ctx, e, toolName, args, failed);
  if (updateHistoryAndCheckPingPong(ctx, callKey, toolName)) return;
  if (checkEmptySearches(ctx, toolName, isError, e.result, args)) return;
  if (tripOnFailureClass(ctx, toolName, e, failed)) return;
  countOutcome(ctx, callKey, toolName, failed, resultToText(e.result));
}
