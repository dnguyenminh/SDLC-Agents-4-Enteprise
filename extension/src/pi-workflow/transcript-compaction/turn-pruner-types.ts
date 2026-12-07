/**
 * SA4E-445 BB1 — the MODELS of the transcript pruner.
 *
 * (Split out of turn-pruner.ts — "separate models" rule: the drop policy and
 * the pruner share the unit shape, they do not share a file.)
 */
import type { Message } from '@earendil-works/pi-ai';

/** One atomic unit of a turn (a user message, an assistant block, a tool pair). */
export interface TaggedUnit {
  /** The messages of the unit (atomic: a toolCall + its toolResult). */
  messages: Message[];
  /** The measured tokens of the unit. */
  tokens: number;
  /** True when the unit STARTS a turn (a user message). */
  isUser: boolean;
  /** True when the unit must survive the first (soft) pruning pass. */
  softProtected: boolean;
  /** True when the unit carries a compaction digest that must NEVER be dropped (JJ28). */
  digestProtected: boolean;
}

/** The options of the Stage-2 pruner. */
export interface TurnPruneOptions {
  estimateTokens?: (text: string) => number;
  protectedToolCallIds?: ReadonlySet<string>;
}

/** The outcome of the Stage-2 pruner. */
export interface TurnPruneResult {
  messages: Message[];
  prunedCount: number;
  tokensAfter: number;
}
