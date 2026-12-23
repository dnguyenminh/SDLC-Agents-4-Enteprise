/** SA4E-445 — observe tool end and message end events (moved from repetitive-guard-events.ts). */

import { estimateStringTokens, toolBudgetTripMessage, TOKEN_HEADROOM_REACHED_MESSAGE } from './dynamic-tool-budget.js';
import { estimateContextTokensOfResult } from './mem-search-compaction.js';
import { handleToolEnd } from './repetitive-guard-doom.js';
import { recordEvidenceResultBeforeCheckpoint } from './evidence-ledger-observe.js';
import { clearCoveredReads } from './repetitive-guard-covered-tracker.js';
import { markCompactedReads } from './evicted-reads-tracker.js';
import { serializeArgs } from './repetitive-tool-call-detector.js';
import { resultToText } from './failure-class-tracker.js';
import type { GuardContext } from './repetitive-guard-context.js';
import type { GuardState } from './repetitive-guard-state.js';

/**
 * SA4E-445 Vòng 2.5 — account one tool result AFTER the compaction.
 *
 * A `mem_search` payload is compacted BEFORE it reaches the transcript (the
 * raw text is offloaded to the temp-KB) ⇒ the raw 61 KB payload never enters
 * the context and the 70% headroom brake no longer fires on a context that
 * was practically EMPTY (the UAT r2 worker never reported).
 *
 * SA4E-445 vá 4: the SDK applies the `tool_result` patch BEFORE it emits
 * `tool_execution_end` (pi-agent-core/agent-loop.js `finalizeExecutedToolCall`)
 * ⇒ the result the guard measures IS the post-patch one. The accounting
 * therefore measures the text the model really pays for: a compacted payload
 * costs its COMPACTED size (never the 61 KB raw) and a payload the dynamic
 * policy kept 100% costs its RAW size (the context really holds it).
 *
 * The LIVE gauge is NOT written here: `liveContextTokensOf()` already falls
 * back to `usedTokens` when the provider reported no usage (the 16K local
 * models never do) ⇒ the gauge and the counter read the SAME number. Freezing
 * `liveContextTokens` here would make it a STALE SNAPSHOT: the brake would
 * keep measuring the first value forever and would NEVER trip again — the
 * regression caught by `s3-s4-context-engineering.test.ts` (the S3 contract
 * "the cumulative tokens survive beginBatch").
 */
function countResultTokens(ctx: GuardContext, toolName: string, result: unknown): void {
  ctx.state.usedTokens += estimateContextTokensOfResult(toolName, result);
}

/**
 * SA4E-454 dot 8.6 Muc 1 — the end of ONE SUCCESSFUL compaction starts a NEW
 * context epoch: the gauge jumps to the post-compaction size immediately (the
 * headroom brake sees the real shrink), the per-epoch read counters reset, and
 * every ledger file-read range earns ONE recovery read (the model may re-read
 * what it legitimately lost — live `01a280f4` re-read `index.ts:98-130` after
 * 2 compactions and was killed as a doom loop).
 */
export function observeCompactionEnd(ctx: GuardContext, e: Record<string, unknown>): void {
  if (e.aborted === true) return;
  const after = Number((e.result as { estimatedTokensAfter?: unknown } | undefined)?.estimatedTokensAfter ?? 0);
  if (Number.isFinite(after) && after > 0) ctx.state.liveContextTokens = after;
  ctx.state.readCounts.clear();
  ctx.state.coveredReadCounts.clear();
  if (!ctx.sessionId) return;
  if (ctx.ledger) markCompactedReads(ctx.sessionId, ctx.ledger.entries);
  clearCoveredReads(ctx.sessionId);
}

/** Rule-normalized key for sandbox policy denials so varying inline code still trips. */
function buildRepeatSignature(toolName: string, args: unknown, result: unknown): { sig: string; policyRule?: string } {
  const text = resultToText(result);
  const m = text.match(/\b(DANGEROUS_ARG_FORBIDDEN|EXECUTABLE_NOT_ALLOWED|SHELL_METACHARS_FORBIDDEN)\b/);
  if (m) {
    const exec = args && typeof args === 'object' && 'executable' in args ? String((args as Record<string, unknown>).executable ?? '') : '';
    return { sig: `${toolName}|${m[1]}|${exec}`, policyRule: m[1] };
  }
  return { sig: `${toolName}|${serializeArgs(args)}` };
}

/** Enforce repeatedToolCallSigs as a CHECKPOINT pivot (never dead stop=error):
 *  >=2 on same policy rule, >=3 on identical non-read/write args. */
function checkRepeatedSignatureTrip(ctx: GuardContext, toolName: string, args: unknown, result: unknown): boolean {
  if (args === undefined || toolName === 'read' || toolName === 'write' || toolName === 'edit') return false;
  const { sig, policyRule } = buildRepeatSignature(toolName, args, result);
  const count = (ctx.state.repeatedToolCallSigs.get(sig) ?? 0) + 1;
  ctx.state.repeatedToolCallSigs.set(sig, count);
  if (policyRule && count >= 2) {
    ctx.state.repeatedToolCallSigs.delete(sig);
    ctx.trip(toolName,
      `TOOL_BUDGET_REACHED (policy pivot): ${toolName} hit ${policyRule} ${count} times (same rule, any args). ` +
      'DO NOT retry inline code — pivot immediately: (1) use find/grep/ls/read directly, ' +
      '(2) run an existing script in the workspace, or (3) delegate to a specialist tab / synthesize from already-verified results.');
    ctx.hooks.onTurnAbort?.(ctx);
    return true;
  }
  if (!policyRule && count >= 3) {
    ctx.state.repeatedToolCallSigs.delete(sig);
    ctx.trip(toolName,
      `TOOL_BUDGET_REACHED (repeat pivot): ${toolName} was called ${count} times with identical arguments. ` +
      'DO NOT repeat it — reuse the earlier result, switch approach, or deliver the best answer from verified evidence now.');
    ctx.hooks.onTurnAbort?.(ctx);
    return true;
  }
  return false;
}

/** Handle one tool_execution_end event. */
export function observeToolEnd(ctx: GuardContext, e: Record<string, unknown>): void {
  const id = String(e.toolCallId ?? '');
  const pending = id ? ctx.state.pendingCalls.get(id) : undefined;
  if (id) ctx.state.pendingCalls.delete(id);
  const toolName = String(e.toolName ?? pending?.toolName ?? '?');
  const args = e.args !== undefined ? e.args : pending?.args;
  const failed = Boolean(e.isError) || !e.toolCallId; // failed if explicit error or no call ID
  // SA4E-445 JJ6: record BEFORE any early return so the brake never drops the
  // last read. Part 18: the returned snapshot = the ledger BEFORE this result
  // (a read must never be covered by itself — see evidence-ledger-observe.ts).
  const priorLedgerEntries = recordEvidenceResultBeforeCheckpoint(ctx, e, toolName, args, failed);
  ctx.state.totalToolCallsInTurn++;
  ctx.digest.observeEnd(e);
  countResultTokens(ctx, toolName, e.result);
  if (checkRepeatedSignatureTrip(ctx, toolName, args, e.result)) return;
  if (ctx.checkTokenHeadroom(toolName)) return;
  if (ctx.enforceBudgets && ctx.state.totalToolCallsInTurn >= ctx.maxCalls) {
    ctx.trip(toolName, toolBudgetTripMessage(ctx.maxCalls));
    ctx.hooks.onTurnAbort?.(ctx);
    return;
  }
  handleToolEnd(ctx, e, toolName, args, priorLedgerEntries);
}

/** Convert streamed chars into tokens WITHOUT the per-chunk rounding. */
function addStreamChars(state: GuardState, chars: number): number {
  state.pendingTextChars += chars;
  const tokens = Math.floor(state.pendingTextChars / 4);
  state.pendingTextChars -= tokens * 4;
  return tokens;
}

/** The usage block of one assistant message (input + cacheRead + output). */
type MessageUsage = { input?: number; cacheRead?: number; output?: number };

function isUsageShape(usage: unknown): usage is MessageUsage {
  return Boolean(usage) && typeof usage === 'object';
}

/** True when the ended message is an ASSISTANT one (the turn counter ticks). */
function isAssistantMessageEnd(e: Record<string, unknown>): boolean {
  const message = e.message as { role?: unknown } | undefined;
  if (message?.role === 'assistant') return true;
  return (e.assistantMessageEvent as { role?: unknown } | undefined)?.role === 'assistant';
}

/**
 * SA4E-445 JJ2 FIX — the usage of a `message_end` event.
 *
 * The SDK carries the assistant message (role + usage) on `e.message` — see
 * `economizer/cost-ledger-extension.ts` (`event.message`) and the scratchpad
 * guard (`extractAssistantToolInfo(e.message)`). The old code read
 * `e.assistantMessageEvent` + `e.usage`, a shape the runtime NEVER emits, so
 * the calibration always returned early and `liveContextTokens` stayed 0.
 * The legacy shape is kept as a fallback for hand-built test events.
 */
function messageEndUsage(e: Record<string, unknown>): MessageUsage | undefined {
  const message = e.message as { role?: unknown; usage?: unknown } | undefined;
  if (message?.role === 'assistant' && isUsageShape(message.usage)) return message.usage;
  const ame = e.assistantMessageEvent as { role?: unknown } | undefined;
  if (ame?.role === 'assistant' && isUsageShape(e.usage)) return e.usage as MessageUsage;
  return undefined;
}

/** Account the prose of the turn (the prose is the deliverable — it never brakes). */
export function observeMessageEnd(ctx: GuardContext, e: Record<string, unknown>): void {
  // SA4E-454 dot 8.6 Muc 3: every assistant message end opens a NEW turn —
  // parallel blocked calls share the current seq (counted once), a retry in a
  // later turn gets the next seq (counted again → still trips at turn 3).
  if (isAssistantMessageEnd(e)) ctx.state.assistantTurnSeq++;
  const usage = messageEndUsage(e);
  if (!usage) return;

  const liveTokens = (usage.input || 0) + (usage.cacheRead || 0) + (usage.output || 0);

  // Calibrate the LIVE context token count (gauge + headroom brake) ONLY on a
  // positive report — a zero/degenerate usage must never wipe a good value.
  // usedTokens is NOT overwritten: it stays `initialTokens + turnDelta` so
  // `getTurnUsedTokens()` keeps reporting the pure per-turn delta (M2/R5).
  if (liveTokens > 0) ctx.state.liveContextTokens = liveTokens;

  // Reset pending text chars so the next observeTextDelta starts clean.
  ctx.state.pendingTextChars = 0;
}