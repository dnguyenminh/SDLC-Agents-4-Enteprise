/** Apply resolved-error, thinking and evidence compaction in wire-size order. */
import type { Message } from '@earendil-works/pi-ai';
import { logger } from '../../logger.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import type { EvidenceCompactionResult } from '../transcript-compaction/evidence-compactor.js';
import { MEM_SEARCH_SAFE_THRESHOLD_TOKENS } from './mem-search-compaction.js';
import { compactResolvedToolErrors } from '../transcript-compaction/resolved-error-compactor.js';
import { compactHistoricalThinkingToTempKb } from '../transcript-compaction/thinking-compactor.js';
import { applyBudgetSteps, totalTokensOf } from './session-eviction-budget.js';
import type { SessionEvictionHookOptions } from './session-eviction-hook.js';

/**
 * SA4E-454 1B-C — the high-water trigger of the thinking/error compaction.
 * At nCtx > 16384 the transcript keeps headroom, so the two compactions run
 * ONLY when the total (text + thinking + toolCall + toolResult, the existing
 * `totalTokensOf` estimator) already fills ~80% of the history budget; the
 * budget pass below then compacts the rest down to ~50% (the >16K tier of
 * `tierThresholds`). At nCtx ≤ 16384 or unknown the OLD behaviour is
 * byte-exact: always compact (the 16K window has no spare room, SA4E-421).
 */
const HIGH_WINDOW_COMPACTION_TRIGGER = 0.8;

function shouldRunHighWindowCompaction(messages: ReadonlyArray<Message>, opts: SessionEvictionHookOptions): boolean {
  const nCtx = opts.nCtx;
  if (typeof nCtx !== 'number' || !Number.isFinite(nCtx) || nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD) return true;
  if (!Number.isFinite(opts.historyBudgetTokens) || opts.historyBudgetTokens <= 0) return true;
  return totalTokensOf(messages) >= opts.historyBudgetTokens * HIGH_WINDOW_COMPACTION_TRIGGER;
}

/** Run (or skip, per the 1B-C gate) the resolved-error + thinking compaction. */
function compactResolvedAndThinking(
  messages: ReadonlyArray<Message>, opts: SessionEvictionHookOptions,
): { working: Message[]; resolvedErrors: number; strippedCount: number } {
  if (!shouldRunHighWindowCompaction(messages, opts)) {
    return { working: [...messages], resolvedErrors: 0, strippedCount: 0 };
  }
  const resolved = compactResolvedToolErrors(messages);
  const thinking = compactHistoricalThinkingToTempKb(resolved.messages, {
    sessionId: opts.sessionId, workspaceRoot: opts.workspaceRoot,
    retainDigestInContext: opts.retainThinkingDigest ?? Boolean(opts.sessionId),
  });
  return { working: thinking.messages, resolvedErrors: resolved.compactedErrors, strippedCount: thinking.strippedCount };
}

export interface EvictionApplicationResult {
  messages: Message[];
  result?: EvidenceCompactionResult;
  usageResetCount?: number;
  thinkingStrippedCount?: number;
  resolvedErrorsCompacted?: number;
  /** SA4E-445 Vòng 2.5 — the mem results compacted by the mem budget pass. */
  memCompactedCount?: number;
}

export function normalizeSessionEvictionOptions(
  opts: number | SessionEvictionHookOptions,
): SessionEvictionHookOptions {
  return typeof opts === 'number' ? { historyBudgetTokens: opts } : opts;
}

interface UsageLike { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number }
function hasPositiveUsage(msg: Message): boolean {
  if ((msg as { role?: unknown }).role !== 'assistant') return false;
  const u = (msg as { usage?: UsageLike }).usage;
  if (!u || typeof u !== 'object') return false;
  const sum = (u.totalTokens || 0) || ((u.input || 0) + (u.output || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0));
  return sum > 0;
}
function zeroUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
}

export function resetAssistantUsageOnClone(messages: ReadonlyArray<Message>): { messages: Message[]; resetCount: number } {
  let resetCount = 0;
  const out = messages.map((msg) => {
    if (!hasPositiveUsage(msg)) return msg;
    resetCount++;
    return { ...msg, usage: zeroUsage() } as Message;
  });
  return { messages: out, resetCount };
}

/**
 * SA4E-445 Vòng 2.5 — the safe threshold of the `mem_search` payloads.
 *
 * At the 16K tier the KB payloads may never eat more than 5.500 tokens of
 * the history (the chat needs the rest). At the bigger tiers the history
 * budget itself is the threshold.
 */
export function memSafeThresholdTokens(opts: SessionEvictionHookOptions): number {
  const budget = opts.historyBudgetTokens;
  const small = typeof opts.nCtx === 'number' && opts.nCtx > 0 && opts.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  return small ? Math.min(budget, MEM_SEARCH_SAFE_THRESHOLD_TOKENS) : budget;
}

function finalizeEviction(
  result: EvidenceCompactionResult, thinking: { strippedCount: number },
  resolvedErrors: number, opts: SessionEvictionHookOptions, memCompactedCount: number,
): EvictionApplicationResult {
  const didCompact = result.evictedCount > 0 || (result.prunedCount ?? 0) > 0
    || (result.truncatedCount ?? 0) > 0 || memCompactedCount > 0;
  const small = typeof opts.nCtx === 'number' && opts.nCtx > 0 && opts.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  if (!didCompact && !small && thinking.strippedCount === 0) {
    return { messages: result.messages, result, usageResetCount: 0, thinkingStrippedCount: 0,
      resolvedErrorsCompacted: resolvedErrors, memCompactedCount };
  }
  const reset = resetAssistantUsageOnClone(result.messages);
  return { messages: reset.messages, result, usageResetCount: reset.resetCount,
    thinkingStrippedCount: thinking.strippedCount, resolvedErrorsCompacted: resolvedErrors, memCompactedCount };
}

/**
 * SA4E-445 Vòng 2.5 (vá 4) — the THREE steps of the context budget live in
 * `session-eviction-budget.ts` (the order is the fix: the mem payloads give
 * way first, the chat only when the total still does not fit, the tombstone
 * only as the last resort).
 */

export function applySessionContextEviction(
  messages: ReadonlyArray<Message>, options: number | SessionEvictionHookOptions,
): EvictionApplicationResult {
  const opts = normalizeSessionEvictionOptions(options);
  // SA4E-454 1B-C: the caller's `opts` is only READ here (normalize returns
  // the same object for object input) — never mutated.
  const pre = compactResolvedAndThinking(messages, opts);
  const working = pre.working;
  if (!Number.isFinite(opts.historyBudgetTokens) || opts.historyBudgetTokens <= 0 || messages.length === 0) {
    return { messages: working, thinkingStrippedCount: pre.strippedCount, resolvedErrorsCompacted: pre.resolvedErrors };
  }
  try {
    const budget = applyBudgetSteps(working, opts, memSafeThresholdTokens(opts));
    return finalizeEviction(budget.result, { strippedCount: pre.strippedCount }, pre.resolvedErrors, opts, budget.compactedCount);
  } catch (err) {
    logger.warn('PI_SESSION_EVIDENCE_EVICTION_FAILED', { error: err instanceof Error ? err.message : String(err) });
    return { messages: working, thinkingStrippedCount: pre.strippedCount, resolvedErrorsCompacted: pre.resolvedErrors };
  }
}
