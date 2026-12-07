/**
 * Usage extraction (SA4E-445 B0).
 *
 * The assistant messages Pi keeps carry the provider's own `usage` block
 * (input / output / cacheRead / cacheWrite / cost). Those are the only
 * trustworthy numbers available for a cost ledger — an estimate of the prompt
 * size cannot see how much of it the provider served from its cache.
 *
 * Extraction is defensive on purpose: the ledger must never throw because a
 * provider reported an unusual shape.
 */

/** Structural subset of a Pi assistant message we rely on. */
export interface AssistantMessageLike {
  role?: string;
  model?: string;
  timestamp?: number;
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    cacheWrite1h?: number;
    totalTokens?: number;
    cost?: { total?: number };
  };
}

/** Extracts the usage block of one assistant message, or undefined when there is none. */
export function extractUsage(message: AssistantMessageLike): TokenUsageShape | undefined {
  if (message?.role !== 'assistant') return undefined;
  const usage = message.usage;
  if (!usage || typeof usage !== 'object') return undefined;
  const total = usage.totalTokens || (usage.input || 0) + (usage.output || 0);
  if (!(total > 0)) return undefined;
  return {
    input: usage.input || 0,
    output: usage.output || 0,
    cacheRead: usage.cacheRead || 0,
    cacheWrite: usage.cacheWrite || 0,
    cacheWrite1h: usage.cacheWrite1h || 0,
    totalTokens: total,
    usd: usage.cost?.total || 0,
  };
}

/** The extracted usage shape (mirrors `TokenUsage`). */
export interface TokenUsageShape {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h: number;
  totalTokens: number;
  usd: number;
}

/** A stable identity for one assistant message (survives cloning / compaction). */
export function usageKey(message: AssistantMessageLike): string {
  const u = message.usage;
  return [
    message.model || '?',
    message.timestamp ?? 0,
    u?.totalTokens ?? 0,
    u?.input ?? 0,
    u?.output ?? 0,
  ].join('|');
}
