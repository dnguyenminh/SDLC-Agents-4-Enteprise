/**
 * SA4E-445 Vòng 2.5 (vá 4) — the BUDGET of the `mem_search` payloads.
 *
 * THE DYNAMIC DECISION: the payload is compacted ONLY when the chat + the
 * payload cross the safe threshold of the tier. Below it the payload stays
 * 100% (the compaction is LOSSY — it drops the `Content:` of every entry).
 * The OLD static rule (a payload longer than 4.000 chars is ALWAYS compacted)
 * threw away information the model needed for nothing — a 6.000-char payload
 * inside a 2.000-token chat fits the budget comfortably.
 *
 * THE ACCOUNTING: the result the guard measures is the POST-PATCH one (the
 * SDK applies the `tool_result` patch BEFORE it emits `tool_execution_end` —
 * pi-agent-core/agent-loop.js `finalizeExecutedToolCall`). The accounting
 * therefore measures the text the model really pays for: a compacted payload
 * costs its COMPACTED size (never the 61 KB raw) and a payload the policy
 * kept 100% costs its RAW size (the context really holds it). The old
 * "assume it was compacted" shortcut UNDER-counted the second case ⇒ the 70%
 * headroom brake measured a context that was NOT empty.
 */
import { extractToolResultText } from '../pi-event-mapper.js';

/** A `mem_search` result longer than this (chars) is compacted (legacy fallback). */
export const MEM_SEARCH_COMPACT_MIN_CHARS = 4000;

/** The default cap of the compacted text (chars). */
export const MEM_SEARCH_COMPACT_MAX_CHARS = 2400;

/**
 * The floor of the compacted text (chars) — the ID + the title + the source of
 * the first entries ALWAYS survive (a compacted payload is never empty and
 * never loses the recall handle of the entry it keeps).
 */
export const MEM_SEARCH_COMPACT_FLOOR_CHARS = 600;

/** The budget context of the compaction. */
export interface MemBudgetContext {
  /** The tokens of the chat (everything that is NOT a mem payload). */
  currentChatTokens?: number;
  /** The threshold the chat + the mem payloads must stay below. */
  safeThresholdTokens?: number;
}

/** The text of a tool result (the text parts joined). */
export function toolResultText(result: unknown): string {
  if (result == null) return '';
  if (typeof result === 'string') return result;
  const text = extractToolResultText(result);
  if (text) return text;
  try { return JSON.stringify(result) ?? ''; } catch { return ''; }
}

/** The tokens of a text (the chars/4 heuristic of the repo). */
export function textTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * True when the raw mem payload must be compacted (the DYNAMIC decision).
 *
 * Without a threshold the LEGACY rule applies (a payload longer than
 * 4.000 chars) — the callers that do not know the tier keep the old
 * behaviour (fail-safe: the payload is compacted, never the opposite).
 */
export function memNeedsCompaction(raw: string, ctx?: MemBudgetContext): boolean {
  const safe = ctx?.safeThresholdTokens;
  if (typeof safe === 'number' && safe > 0) {
    return (ctx?.currentChatTokens ?? 0) + textTokens(raw) > safe;
  }
  return raw.length > MEM_SEARCH_COMPACT_MIN_CHARS;
}

/**
 * The cap of the compacted text (chars) — the share of the budget that is left.
 *
 * The floor (`MEM_SEARCH_COMPACT_FLOOR_CHARS`) wins over the allowance: a
 * compacted payload ALWAYS keeps the ID + the title + the source of the first
 * entries (the recall handle), even when the allowance is tiny.
 */
export function memCompactMaxChars(ctx: MemBudgetContext | undefined, rawChars: number): number {
  const safe = ctx?.safeThresholdTokens;
  if (typeof safe !== 'number' || safe <= 0) return MEM_SEARCH_COMPACT_MAX_CHARS;
  const allowance = Math.max(0, safe - (ctx?.currentChatTokens ?? 0)) * 4;
  const cap = Math.min(allowance, MEM_SEARCH_COMPACT_MAX_CHARS);
  return Math.min(rawChars, Math.max(MEM_SEARCH_COMPACT_FLOOR_CHARS, cap));
}

/**
 * The tokens a tool result occupies in the context (AFTER the patch).
 *
 * @param toolName - the tool of the result (kept for the call signature)
 */
export function estimateContextTokensOfResult(toolName: string, result: unknown): number {
  return textTokens(toolResultText(result));
}
