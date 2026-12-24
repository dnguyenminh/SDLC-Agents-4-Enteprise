/**
 * KSA-158/159: Token Budget Manager — estimates tokens and assembles context within budget.
 *
 * SA4E-468: the character ratio moved from 4 to 3 (the conservative ratio of
 * `token-estimator.ts`). The old `char/4` heuristic UNDER-estimated the dense
 * Pega prompts by at least 6.7 % and let 14,886 prompts through the provider's
 * 32,768-token window (TDD §5.1).
 */

/**
 * The conservative character ratio — MUST match `token-estimator.ts`
 * (`CONSERVATIVE_CHARS_PER_TOKEN`) so the two estimators can never disagree.
 */
export const CHARS_PER_TOKEN = 3;

export class TokenBudgetManager {
  private budget: number;
  private consumed: number = 0;

  constructor(budget: number) {
    this.budget = Math.max(budget, 500); // Minimum 500 tokens
  }

  static estimateTokens(content: any): number {
    const dummy = new TokenBudgetManager(1);
    return dummy.estimateTokens(content);
  }

  /** Estimate token count for content (~3 chars per token — conservative). */
  estimateTokens(content: any): number {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    return Math.ceil(text.length / CHARS_PER_TOKEN);
  }

  /** Check if tokens can fit within remaining budget. */
  canFit(tokens: number): boolean {
    return this.consumed + tokens <= this.budget;
  }

  /** Consume tokens from budget. */
  consume(tokens: number): void {
    this.consumed += tokens;
  }

  /** Mark budget as fully consumed. */
  consumeAll(): void {
    this.consumed = this.budget;
  }

  /** Get remaining token budget. */
  remaining(): number {
    return Math.max(0, this.budget - this.consumed);
  }

  /** Get total tokens consumed. */
  used(): number {
    return this.consumed;
  }

  /** Check if budget is effectively exhausted (<50 tokens remaining). */
  isExhausted(): boolean {
    return this.remaining() < 50;
  }

  /** Truncate content to fit remaining budget. */
  truncateToFit(content: any): any {
    const maxChars = this.remaining() * CHARS_PER_TOKEN;

    if (typeof content === 'string') {
      if (content.length <= maxChars) return content;
      return content.substring(0, maxChars) + '\n... (truncated)';
    }

    if (Array.isArray(content)) return this.truncateArrayToChars(content, maxChars);
    const text = JSON.stringify(content);
    if (text.length <= maxChars) return content;
    return text.substring(0, maxChars);
  }

  /** Keep the leading items whose JSON fits in `maxChars`. */
  private truncateArrayToChars(items: any[], maxChars: number): any[] {
    let chars = 0;
    const result: any[] = [];
    for (const item of items) {
      const itemStr = JSON.stringify(item);
      if (chars + itemStr.length > maxChars) break;
      result.push(item);
      chars += itemStr.length;
    }
    return result;
  }
  /**
   * Assemble multiple sections into a result within token budget.
   * Sections are sorted by priority (lower = higher priority).
   */
  assemble(
    sections: Record<string, { content: any; priority: number }>,
    budget: number
  ): { result: Record<string, any>; tokenCount: number; included: string[]; excluded: string[] } {
    const sorted = Object.entries(sections)
      .filter(([_, v]) => v.content != null)
      .sort(([_, a], [__, b]) => a.priority - b.priority);

    const result: Record<string, any> = {};
    let usedTokens = 0;
    const included: string[] = [];
    const excluded: string[] = [];
    for (const [key, { content }] of sorted) {
      const placed = this.place(content, budget - usedTokens);
      if (!placed) { excluded.push(key); continue; }
      result[key] = placed.content;
      usedTokens += placed.tokens;
      included.push(placed.truncated ? `${key} (truncated: ${placed.content.length}/${content.length})` : key);
    }
    return { result, tokenCount: usedTokens, included, excluded };
  }

  /** Fit a section into the remaining tokens: whole, or (arrays only) truncated; null when nothing fits. */
  private place(content: any, remaining: number): { content: any; tokens: number; truncated: boolean } | null {
    const tokens = this.estimateTokens(content);
    if (tokens <= remaining) return { content, tokens, truncated: false };
    if (!Array.isArray(content) || content.length === 0) return null;
    const truncated = this.truncateArray(content, remaining);
    return truncated.length > 0 ? { content: truncated, tokens: this.estimateTokens(truncated), truncated: true } : null;
  }
  private truncateArray(arr: any[], tokenBudget: number): any[] {
    const result: any[] = [];
    let used = 0;
    for (const item of arr) {
      const tokens = this.estimateTokens(item);
      if (used + tokens > tokenBudget) break;
      result.push(item);
      used += tokens;
    }
    return result;
  }
}
