/**
 * SA4E-445 Vòng 2.5 (vá 4) — the CONTEXT BUDGET of a session transcript.
 *
 * THE THREE STEPS (the ORDER is the fix):
 *   1. the `mem_search` payloads give way FIRST (the shape: the ID + title +
 *      path of every entry stay — nothing is dropped);
 *   2. the CHAT is evicted AFTER that (the old tool results go first — the
 *      newest read is protected; the mem payloads are EXEMPT);
 *   3. the tombstone (the payload is dropped entirely) is the LAST resort —
 *      it is only allowed when the chat is already at its minimum.
 *
 * THE OLD ORDER evicted the chat FIRST and compacted the mem payloads after —
 * a 2.000-token chat lost its old tool results although the 15.263-token mem
 * payload could have been compacted alone (the UAT r2 replay: the chat was
 * gutted while the payload stayed).
 *
 * THE TWO BUDGETS ARE INDEPENDENT (SA4E-445 Vòng 6 — Trụ cột 1):
 *   - the MEM budget (`safe` = `memSafeThresholdTokens`, <= 5.500 at the 16K
 *     tier) governs the `mem_search` payloads (steps 1 + 3) — a KB payload is
 *     re-derivable, so it gives way first and it NEVER eats the chat;
 *   - the CHAT budget (`chatEvictionBudgetTokens`) governs the CHAT eviction
 *     (step 2) — the read results of the worker live here, so the budget must
 *     NOT be clamped by the mem threshold (the 5.500 clamp evicted the worker
 *     file right after Turn 1 — the dupRead 1..5 of the UAT r3).
 *
 * At the 16K tier the CHAT budget is `min(historyBudgetTokens, 8.500)`; the
 * 32K tier caps it at `floor(nCtx × 0.52)` and the 64K+/128K+ tiers keep the
 * history budget (SA4E-454 — the cap SCALES with the window, the 16384 cliff
 * is gone; the ≤16384 tier is byte-exact).
 */
import type { Message } from '@earendil-works/pi-ai';
import { logger } from '../../logger.js';
import { evictToolResultsByScore, type EvidenceCompactionResult } from '../transcript-compaction/evidence-compactor.js';
import {
  chatTokensOfTranscript, compactMemResultsToBudget, compactMemResultsToShape, memTokensOf,
  memToolCallIds, type MemBudgetOptions,
} from '../transcript-compaction/mem-budget-compactor.js';
import { offloadMemRaw } from './mem-search-offload.js';
import { getExemptEvidenceIds } from './session-evidence-store.js';
import { markEvictedReads } from './evicted-reads-tracker.js';
import { offloadEvictedToolsToTempKb } from '../transcript-compaction/thinking-compactor.js';
import type { SessionEvictionHookOptions } from './session-eviction-hook.js';
import { chatEvictionCapForWindow } from './window-scaling-policy.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';

/** The chat never shrinks below this (the worker keeps a working context). */
const MIN_CHAT_BUDGET_TOKENS = 512;

/**
 * The cap of the CHAT eviction budget at the small tier (16K).
 *
 * SA4E-445 Vòng 6 (Trụ cột 1): the chat keeps up to 8.500 tokens — it is
 * ALWAYS below the 70% headroom of the 16K window (9.117) and it leaves more
 * than 7.000 tokens for the thinking + the output.
 */
export const WORKER_16K_CHAT_BUDGET_CAP = 8500;

/**
 * SA4E-454 1B-C: Hysteresis trigger for context eviction.
 *
 * For nCtx ≤ 16384: 100% (no hysteresis — trigger at 100% = current behavior).
 * For nCtx > 16384: trigger at 80%, recover at 50% (hysteresis ~80% → 50%).
 *
 * This prevents oscillation around the eviction threshold for larger context windows.
 */
function getEvictionTrigger(opts: SessionEvictionHookOptions): { trigger: number; recover: number } {
  const nCtx = opts.nCtx;
  const isSmallTier = typeof nCtx === 'number' && nCtx > 0 && nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD;
  if (isSmallTier) {
    // ≤ 16384: 100% — no hysteresis, trigger at 100%
    return { trigger: 1.0, recover: 1.0 };
  }
  // > 16384: hysteresis ~80% → 50%
  return { trigger: 0.8, recover: 0.5 };
}

/** The offload of a compacted mem payload (the evidence survives the run). */
function memOffloadOption(opts: SessionEvictionHookOptions): MemBudgetOptions {
  if (!opts.sessionId) return {};
  return {
    offload: (raw: string, toolCallId: string) =>
      offloadMemRaw(opts.sessionId as string, opts.workspaceRoot, raw, toolCallId),
  };
}

/** The total tokens of a transcript (the chat + the mem payloads). */
export function totalTokensOf(messages: ReadonlyArray<Message>): number {
  return chatTokensOfTranscript(messages) + memTokensOf(messages);
}

/** Log the eviction (telemetry must never break the request). */
function notifyEviction(result: EvidenceCompactionResult, opts: SessionEvictionHookOptions): void {
  const prunedCount = result.prunedCount ?? 0, truncatedCount = result.truncatedCount ?? 0;
  if (result.evictedCount <= 0 && prunedCount <= 0 && truncatedCount <= 0) return;
  try {
    logger.info('PI_SESSION_EVIDENCE_EVICTED', {
      evictedCount: result.evictedCount, prunedCount, truncatedCount,
      tokensBefore: result.tokensBefore, tokensAfter: result.tokensAfter, preservedCount: result.preservedIds.length,
    });
    opts.onEvicted?.(result);
  } catch { /* telemetry must never break the request */ }
}

/**
 * The CHAT eviction budget — INDEPENDENT of the mem payload budget.
 *
 * SA4E-445 Vòng 6 (Trụ cột 1): the chat eviction used to reuse `safe` (the
 * mem threshold, <= 5.500 at the 16K tier) ⇒ the worker lost its file right
 * after Turn 1 (the 75% trigger fired at 4.125 tokens). At the small tier the
 * chat budget is `min(historyBudgetTokens, 8.500)`; at the bigger tiers it
 * stays the history budget (the behaviour before Trụ cột 1).
 *
 * SA4E-454: the cap SCALES with the window (`chatEvictionCapForWindow`):
 * 16K → `min(hist, 8.500)`, 32K → `min(hist, floor(nCtx×0.52))`, 64K+/128K+
 * → the history budget. The `max(512, min(budget, cap))` FORM is unchanged,
 * so the 16K tier stays byte-exact.
 */
export function chatEvictionBudgetTokens(opts: SessionEvictionHookOptions): number {
  const budget = opts.historyBudgetTokens;
  const nCtx = opts.nCtx;
  // An UNKNOWN window keeps the OLD behaviour (the history budget, no cap) —
  // the cap can only be scaled against a KNOWN capacity.
  const knownWindow = typeof nCtx === 'number' && Number.isFinite(nCtx) && nCtx > 0;
  const cap = knownWindow ? chatEvictionCapForWindow(nCtx, budget) : budget;
  return Math.max(MIN_CHAT_BUDGET_TOKENS, Math.min(budget, cap));
}

/**
 * The eviction of the chat (the target is the TOTAL of the transcript).
 *
 * SA4E-445 vá 4: the target is the CHAT budget (not `chatBudget - memAfter`)
 * — the eviction measures the WHOLE transcript, so passing the budget drives
 * `chatAfter + memAfter <= budget` (the mem payloads are already compacted).
 *
 * The mem payloads are EXEMPT: the chat eviction owns the CHAT only — the mem
 * payloads belong to the mem budget (the shape pass + the hard pass). Without
 * the exemption the eviction could tombstone a mem payload (an entry the model
 * still needs) when the chat is already at its minimum.
 */
function performEviction(
  working: Message[], opts: SessionEvictionHookOptions, budgetTokens?: number,
  extraExemptIds: readonly string[] = [],
): EvidenceCompactionResult {
  const stored = opts.getExemptEvidenceIds?.() ?? (opts.sessionId ? getExemptEvidenceIds(opts.sessionId, opts.workspaceRoot) : undefined);
  const ids = new Set([...(opts.exemptEvidenceIds ?? []), ...(stored ?? []), ...extraExemptIds]);
  const compactorOpts = { ...opts, ...(ids.size ? { exemptEvidenceIds: ids } : {}) };
  const result = evictToolResultsByScore(working, budgetTokens ?? opts.historyBudgetTokens, compactorOpts);
  if (result.evictedCount > 0 || (result.prunedCount ?? 0) > 0) {
    if (result.evictedCount > 0) markEvictedReads(opts.sessionId, working, result.messages);
    offloadEvictedToolsToTempKb(working, result.messages, opts);
  }
  notifyEviction(result, opts);
  return result;
}

/**
 * The THREE steps of the context budget (see the header of this module).
 *
 * SA4E-445 vá 4 (P0) — TWO INDEPENDENT BUDGETS, ONE ORDER:
 *   - the MEM budget (`safe`) governs the mem payloads (steps 1 + 3);
 *   - the CHAT eviction keeps its OWN trigger (SA4E-421: the chat above 75%
 *     of its budget) — it is decided INSIDE `evictToolResultsByScore`, so it
 *     is a NO-OP when the chat fits. The CHAT budget is the tier-aware
 *     `chatEvictionBudgetTokens(opts)` (SA4E-445 Vòng 6 — Trụ cột 1).
 *
 * WHY THE CHAT EVICTION IS NOT GATED BY `total > safe` (the regression of the
 * first vá-4 draft): the gate moved the chat trigger from "75% of the history
 * budget" to "100% of the safe threshold" AND the estimator from chars/3 to
 * chars/4 ⇒ the eviction fired 40% later ⇒ the SA4E-421 contract broke
 * (`wave6-runtime-wiring` + `wave6c-wiring-fixes`: the stale tool result was
 * NOT evicted any more). The mem steps keep the `safe` gate; the chat keeps
 * its own.
 */
export function applyBudgetSteps(
  working: Message[], opts: SessionEvictionHookOptions, safe: number,
): { result: EvidenceCompactionResult; compactedCount: number } {
  const budgetOpts = memOffloadOption(opts);
  // STEP 1 — the mem payloads give way (the shape: the ID + title + path stay).
  let messages = working;
  let compactedCount = 0;
  if (totalTokensOf(working) > safe) {
    const shape = compactMemResultsToShape(working, safe, budgetOpts);
    messages = shape.messages;
    compactedCount = shape.compactedCount;
  }
  // STEP 2 — the CHAT is evicted AFTER the mem gave way (its OWN budget:
  // `chatEvictionBudgetTokens` — NOT `safe`, the mem threshold — Vòng 6).
  const eviction = performEviction(messages, opts, chatEvictionBudgetTokens(opts), memToolCallIds(messages));
  messages = eviction.messages;
  // STEP 3 — the chat is at its minimum and the total still does not fit ⇒ the tombstone.
  if (totalTokensOf(messages) > safe) {
    const hard = compactMemResultsToBudget(messages, safe, budgetOpts);
    messages = hard.messages;
    compactedCount = Math.max(compactedCount, hard.compactedCount);
  }
  return { result: { ...eviction, messages }, compactedCount };
}
