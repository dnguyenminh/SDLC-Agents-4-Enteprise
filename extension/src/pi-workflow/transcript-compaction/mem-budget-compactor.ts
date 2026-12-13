/**
 * SA4E-445 Vòng 2.5 — the `mem_search` BUDGET of the transcript (Tầng 2).
 *
 * THE MEASURED DEFECT: the transcript carried ONE `mem_search` result of
 * 61.050 chars (15.263 tokens). The history budget of a peer worker is
 * computed from the usable context, so the eviction could keep a payload
 * that the 16K window cannot hold ⇒ the "context overflow" of Bug 3.
 *
 * THE CONTRACT: `chatAfter + memAfter <= safeThreshold` (≤5.500 tokens at the
 * 16K tier). The mem payloads are the ONLY re-derivable part of the
 * transcript (the model can call `mem_search` again with a smaller limit),
 * so they are the part that gives way.
 *
 * SA4E-445 vá 4 — the budget has TWO levels:
 *   1. the SHAPE (soft): every mem result becomes its ID + title + path — the
 *      entries stay recallable, NOTHING is dropped;
 *   2. the HARD pass: the share of each result is proportional to the
 *      remaining allowance and the OLDEST results are dropped to a tombstone
 *      when the chat alone already fills the budget.
 *
 * The chat itself is NEVER touched here — the eviction owns it.
 *
 * THE ESTIMATOR (chars/4) is the SAME one the tool-feedback patch uses
 * (`mem-search-budget.ts`): the two tiers must agree on "does chat + mem fit
 * in the safe threshold?". The eviction itself keeps its own CONSERVATIVE
 * accounting (chars/3 — `estimateWireTokens`) ⇒ the transcript can only be
 * SMALLER after the eviction than this module measures it.
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';
import { buildToolNameMap } from './evidence-compactor-model.js';
import { textTokens } from '../session-host/mem-search-budget.js';
import {
  chatTokensOf, isMemResult, memIndices, replaceText, tokensAt, type TokenFn,
} from './mem-budget-model.js';
import {
  compactMemSearchText, memOffloadNote, MEM_SEARCH_DROPPED_MARKER,
} from '../session-host/mem-search-compaction.js';

/** The result of the mem budget pass. */
export interface MemBudgetResult {
  messages: Message[];
  /** The tokens of everything that is NOT a mem result. */
  chatTokens: number;
  /** The tokens of the mem results BEFORE the pass. */
  memBeforeTokens: number;
  /** The tokens of the mem results AFTER the pass. */
  memAfterTokens: number;
  /** The number of compacted mem results. */
  compactedCount: number;
}

/** The options of the mem budget pass. */
export interface MemBudgetOptions {
  estimateTokens?: (text: string) => number;
  /** The offload of the raw payload (returns the temp-KB entry id). */
  offload?: (raw: string, toolCallId: string) => string | undefined;
}

/** The offload note of one raw payload (the evidence survives the compaction). */
function noteOf(raw: string, toolCallId: string, opts: MemBudgetOptions): string {
  const entryId = opts.offload?.(raw, toolCallId);
  return memOffloadNote(raw.length, entryId);
}

/**
 * The SHAPE of ONE mem result (the ID + the title + the source of EVERY entry).
 *
 * NOTHING is dropped here: the cap is the raw size ⇒ the shape (one line per
 * entry) always fits. The entries stay recallable through `mem_get(id)`.
 */
function shapeOne(msg: Message, opts: MemBudgetOptions): Message {
  const raw = flattenContent((msg as { content?: unknown }).content);
  const toolCallId = String((msg as { toolCallId?: unknown }).toolCallId ?? 'mem_search');
  return replaceText(msg, compactMemSearchText(raw, {
    maxChars: raw.length, offloadNote: noteOf(raw, toolCallId, opts),
  }).text);
}

/** The tokens of the mem payloads of a transcript (the part that gives way). */
export function memTokensOf(messages: ReadonlyArray<Message>, opts: MemBudgetOptions = {}): number {
  const tokenFn = opts.estimateTokens ?? textTokens;
  const map = buildToolNameMap(messages);
  return tokensAt(messages, memIndices(messages, map), tokenFn);
}

/**
 * The tool-call ids of the mem results.
 *
 * SA4E-445 vá 4: the CHAT eviction must never tombstone a mem payload — the
 * mem payloads are owned by the mem budget (the shape pass + the hard pass).
 * The chat eviction only evicts the CHAT (the old tool results).
 */
export function memToolCallIds(messages: ReadonlyArray<Message>): string[] {
  const map = buildToolNameMap(messages);
  const ids: string[] = [];
  messages.forEach((m, i) => {
    if (!isMemResult(m, map)) return;
    const id = String((m as { toolCallId?: unknown }).toolCallId ?? `mem-${i}`);
    if (id) ids.push(id);
  });
  return ids;
}

/** The tokens of the chat part of a transcript (everything that is NOT a mem payload). */
export function chatTokensOfTranscript(messages: ReadonlyArray<Message>, opts: MemBudgetOptions = {}): number {
  const tokenFn = opts.estimateTokens ?? textTokens;
  const map = buildToolNameMap(messages);
  return chatTokensOf(messages, memIndices(messages, map), tokenFn);
}

/** The SHAPE pass (soft): every mem result keeps its ID + title + path. */
export function compactMemResultsToShape(
  messages: ReadonlyArray<Message>, safeThresholdTokens: number, opts: MemBudgetOptions = {},
): MemBudgetResult {
  const tokenFn = opts.estimateTokens ?? textTokens;
  const map = buildToolNameMap(messages);
  const memIdx = memIndices(messages, map);
  const chatTokens = chatTokensOf(messages, memIdx, tokenFn);
  const memBefore = tokensAt(messages, memIdx, tokenFn);
  const base = { messages: [...messages], chatTokens, memBeforeTokens: memBefore, memAfterTokens: memBefore, compactedCount: 0 };
  if (!memIdx.length || chatTokens + memBefore <= safeThresholdTokens) return base;
  const out = [...messages];
  for (const i of memIdx) out[i] = shapeOne(out[i], opts);
  return { messages: out, chatTokens, memBeforeTokens: memBefore, memAfterTokens: tokensAt(out, memIdx, tokenFn), compactedCount: memIdx.length };
}

/**
 * Apply SHAPE pass: compact all mem results to ID + title + path (shapeOne).
 */
function applyShapePass(messages: Message[], memIdx: number[], opts: MemBudgetOptions): Message[] {
  const out = [...messages];
  for (const i of memIdx) out[i] = shapeOne(out[i], opts);
  return out;
}

/**
 * Apply DROPPED_MARKER pass: drop oldest entries first until under budget.
 */
function applyDropPass(
  messages: Message[], memIdx: number[], chatTokens: number, safeThresholdTokens: number, tokenFn: (text: string) => number
): { messages: Message[]; after: number } {
  const out = [...messages];
  let after = tokensAt(messages, memIdx, tokenFn);
  for (const i of memIdx) {
    if (chatTokens + after <= safeThresholdTokens) break;
    out[i] = replaceText(out[i], MEM_SEARCH_DROPPED_MARKER);
    after = tokensAt(out, memIdx, tokenFn);
  }
  return { messages: out, after };
}

/**
 * The HARD pass: TWO FIXED DISCRETE STATES (SA4E-454 1B-B).
 *
 * 1. SHAPE FIXED: every mem result compacted to its ID + title + path (shapeOne).
 * 2. DROPPED_MARKER FIXED: oldest entries dropped entirely to tombstone.
 *
 * NO sliding share formula — drop oldest entries first until under budget.
 */
export function compactMemResultsToBudget(
  messages: ReadonlyArray<Message>, safeThresholdTokens: number, opts: MemBudgetOptions = {},
): MemBudgetResult {
  const tokenFn = opts.estimateTokens ?? textTokens;
  const map = buildToolNameMap(messages);
  const memIdx = memIndices(messages, map);
  const chatTokens = chatTokensOf(messages, memIdx, tokenFn);
  const memBefore = tokensAt(messages, memIdx, tokenFn);
  const base = { messages: [...messages], chatTokens, memBeforeTokens: memBefore, memAfterTokens: memBefore, compactedCount: 0 };
  if (!memIdx.length || chatTokens + memBefore <= safeThresholdTokens) return base;

  // STATE 1: SHAPE FIXED
  const afterShape = applyShapePass([...messages], memIdx, opts);
  let after = tokensAt(afterShape, memIdx, tokenFn);

  // STATE 2: DROPPED_MARKER FIXED
  const { messages: droppedMessages, after: afterDrop } = applyDropPass(afterShape, memIdx, chatTokens, safeThresholdTokens, tokenFn);

  return { messages: droppedMessages, chatTokens, memBeforeTokens: memBefore, memAfterTokens: afterDrop, compactedCount: memIdx.length };
}
