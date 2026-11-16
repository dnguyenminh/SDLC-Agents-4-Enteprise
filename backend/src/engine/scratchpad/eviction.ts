/**
 * SA4E-421 — Context eviction (16K Doc §8).
 *
 * Score:  S_evict = (Age_in_Turns × 200) + Token_Count − (Referenced_In_Last_Thought × 1000)
 * Rules:
 *  - Batch evict when history exceeds ~75% of the token budget.
 *  - Evict in-place → tombstone that PRESERVES tool_call_id.
 *  - Exempt: evidence IDs referenced by the scratchpad; code currently in use.
 *
 * The budget number comes from the caller — SA4E-422's runtime token budget
 * calculator computes `options.tokenBudget`; this engine stays deterministic
 * using Σ estimateTokens(message content) for its own accounting.
 */

import { estimateTokens } from '../agent-tools/tool-context.js';

export const EVICTION_AGE_WEIGHT = 200;
export const EVICTION_REFERENCE_CREDIT = 1000;
export const EVICTION_THRESHOLD = 0.75;
/** Batch eviction drains down to this fraction (headroom below threshold). */
export const EVICTION_TARGET = 0.7;
/** Cost of a tombstone placeholder (tool_call_id kept). */
export function tombstoneTokens(toolCallId: string): number {
  return estimateTokens(`[evicted tool_call_id=${toolCallId}]`);
}

export interface HistoryMessage {
  toolCallId: string;
  role: 'tool' | 'assistant' | 'user';
  content: string;
  /** turns since the message was appended (0 = current turn). */
  ageTurns: number;
  /**
   * Evidence IDs (ToolResult.evidenceIds) carried by this TOOL message. The
   * scratchpad references evidence IDs, NOT tool_call_ids, so exemption is
   * resolved through this mapping (see historyMessageFromToolResult).
   */
  evidenceIds?: string[];
  /** referenced in the model's last thought → protective −1000 credit. */
  referencedInLastThought?: boolean;
  /** code artifact currently in use (e.g. last read_code_block) — never evict. */
  inUse?: boolean;
  evicted?: boolean;
}

export interface EvictionOptions {
  /** Runtime budget for history+scratchpad (SA4E-422 supplies the value). */
  tokenBudget: number;
  threshold?: number;
  target?: number;
  /** evidence IDs referenced by the scratchpad — exempt from eviction. */
  exemptEvidenceIds?: Set<string>;
}

export interface EvictionResult {
  messages: HistoryMessage[];
  evictedToolCallIds: string[];
  exemptedToolCallIds: string[];
  tokensBefore: number;
  tokensAfter: number;
  batchTriggered: boolean;
}

/** S_evict — higher means evict sooner. Exempt messages return -Infinity. */
export function evictionScore(msg: HistoryMessage, exempt: boolean): number {
  if (exempt || msg.inUse) return Number.NEGATIVE_INFINITY;
  const referenced = msg.referencedInLastThought ? EVICTION_REFERENCE_CREDIT : 0;
  return msg.ageTurns * EVICTION_AGE_WEIGHT + estimateTokens(msg.content) - referenced;
}

/**
 * Only TOOL results are evictable (§8): user/assistant turns are never
 * tombstoned. Within tool messages: in-use code, already-evicted entries and
 * entries whose evidence IDs the scratchpad references are exempt.
 */
function isExempt(msg: HistoryMessage, opts: EvictionOptions): boolean {
  if (msg.role !== 'tool' || msg.inUse || msg.evicted) return true;
  const exemptIds = opts.exemptEvidenceIds;
  return !!exemptIds && (msg.evidenceIds ?? []).some((id) => exemptIds.has(id));
}

/** Build a history message for a tool result, carrying its evidence IDs. */
export function historyMessageFromToolResult(
  toolCallId: string,
  result: { dsl: string; evidenceIds: string[] },
  ageTurns = 0,
): HistoryMessage {
  return { toolCallId, role: 'tool', content: result.dsl, ageTurns, evidenceIds: [...result.evidenceIds] };
}
function totalTokens(messages: HistoryMessage[]): number {
  return messages.reduce(
    (sum, m) => sum + (m.evicted ? tombstoneTokens(m.toolCallId) : estimateTokens(m.content)),
    0,
  );
}

/** In-place tombstone: content dropped, tool_call_id preserved (§8 rule). */
function tombstone(msg: HistoryMessage): HistoryMessage {
  return { ...msg, content: `[evicted tool_call_id=${msg.toolCallId}]`, evicted: true };
}

/**
 * Batch eviction: when tokens > budget × threshold, evict highest-score
 * messages in ONE batch until tokens ≤ budget × target (or nothing left).
 */
export function batchEvict(messages: HistoryMessage[], opts: EvictionOptions): EvictionResult {
  const threshold = opts.threshold ?? EVICTION_THRESHOLD;
  const target = opts.target ?? EVICTION_TARGET;
  const tokensBefore = totalTokens(messages);
  const exempted = messages.filter((m) => m.role === 'tool' && isExempt(m, opts)).map((m) => m.toolCallId);

  if (tokensBefore <= opts.tokenBudget * threshold) {
    return {
      messages,
      evictedToolCallIds: [],
      exemptedToolCallIds: exempted,
      tokensBefore,
      tokensAfter: tokensBefore,
      batchTriggered: false,
    };
  }

  // Rank by message INDEX: tool_call_id is shared with the assistant message that issued the call.
  const ranked = messages
    .map((msg, idx) => ({ msg, idx }))
    .filter(({ msg }) => !isExempt(msg, opts))
    .map(({ msg, idx }) => ({ msg, idx, score: evictionScore(msg, false) }))
    .sort((a, b) => b.score - a.score);

  const out = [...messages];
  const evictedToolCallIds: string[] = [];
  let current = tokensBefore;
  const targetTokens = opts.tokenBudget * target;
  for (const { msg, idx } of ranked) {
    if (current <= targetTokens) break;
    const before = estimateTokens(out[idx].content);
    out[idx] = tombstone(out[idx]);
    current -= before - tombstoneTokens(msg.toolCallId);
    evictedToolCallIds.push(msg.toolCallId);
  }
  const tokensAfter = totalTokens(out);
  return {
    messages: out,
    evictedToolCallIds,
    exemptedToolCallIds: exempted,
    tokensBefore,
    tokensAfter,
    batchTriggered: true,
  };
}
