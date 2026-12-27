/**
 * ContextUsageTracker — KSA-249
 * Tracks token consumption per category per tab.
 * Categories: conversation, mcpTools, steering.
 * Provides payload for webview context usage panel.
 */

import { ContextThreshold } from "./conversation-types";

export interface ContextUsagePayload {
  tabId: string;
  conversation: { tokens: number; percentage: number };
  mcpTools: { tokens: number; percentage: number };
  steering: { tokens: number; percentage: number };
  total: { tokens: number; percentage: number; threshold: ContextThreshold };
  maxTokens: number;
}

interface TabContextUsage {
  conversation: number;
  mcpTools: number;
  steering: number;
  /**
   * SA4E-454 m3 Bug #5: the REAL usage reported by the Pi SDK
   * (`message_end` → `message.usage`) for THIS tab. When present it wins
   * over the chars/4 estimate for `total` — a worker tab whose webview
   * history is empty must never report 0 while the LLM really burned
   * 31,714 tokens.
   */
  liveTokens?: number;
  /** SA4E-454 m3 Bug #5: per-tab real context window (tabs may run different models). */
  liveMaxTokens?: number;
}

/** Thresholds for context usage state */
const THRESHOLDS = {
  safe: 0.6,
  warning: 0.8,
  critical: 0.95,
};

export class ContextUsageTracker {
  private tabUsage: Map<string, TabContextUsage> = new Map();
  private maxTokens: number;
  // SA4E-454 UI fix — SESSION baselines of the REAL tool/steering load (root tab,
  // from tools/list + steering loader). A subagent's first peer:context carries
  // mcpTools=0/steering=0; seed its breakdown from these (capped to the live total).
  private baselineMcpTools = 0;
  private baselineSteering = 0;

  /**
   * Last-resort denominator ONLY when the engine is entirely unreachable (no
   * resolved-model context window AND no probe value). SA4E-369: this is never
   * the primary source — maxTokens is always synced from getModelContextWindow()
   * (the model's real context window) on panel ready, so this value is transient.
   */
  constructor(maxTokens = 128000) {
    this.maxTokens = maxTokens;
  }

  /**
   * Update conversation token count from messages.
   */
  updateFromMessages(tabId: string, messages: Array<{ content: string }>): void {
    const usage = this.getOrCreateUsage(tabId);
    let total = 0;
    for (const msg of messages) {
      total += this.estimateTokens(msg.content);
    }
    usage.conversation = total;
  }

  /**
   * Add tokens from tool results.
   */
  addToolTokens(tabId: string, toolResult: string): void {
    const usage = this.getOrCreateUsage(tabId);
    usage.mcpTools += this.estimateTokens(toolResult);
    // SA4E-454 UI fix: remember the root tab's REAL tool load as the baseline.
    if (usage.mcpTools > 0) this.baselineMcpTools = usage.mcpTools;
  }

  /**
   * Update steering token count from loaded steering content.
   */
  updateSteeringTokens(tabId: string, steeringContent: string[]): void {
    const usage = this.getOrCreateUsage(tabId);
    let total = 0;
    for (const content of steeringContent) {
      total += this.estimateTokens(content);
    }
    usage.steering = total;
    // SA4E-454 UI fix: remember the root tab's REAL steering load as baseline.
    if (total > 0) this.baselineSteering = total;
  }

  /**
   * Set max tokens (e.g., when model changes).
   */
  setMaxTokens(maxTokens: number): void {
    this.maxTokens = maxTokens;
  }

  /**
   * SA4E-454 m3 Bug #5: record the REAL usage of one tab from the Pi SDK
   * (`message.usage` on `message_end`) — source of truth over chars/4.
   * A zero/degenerate report never wipes a good value.
   */
  updateFromLiveUsage(tabId: string, usedTokens: number, maxTokens?: number): void {
    const usage = this.getOrCreateUsage(tabId);
    if (usedTokens > 0) usage.liveTokens = Math.floor(usedTokens);
    if (typeof maxTokens === "number" && maxTokens > 0) usage.liveMaxTokens = Math.floor(maxTokens);
    // SA4E-454 UI fix: a subagent's FIRST peer:context has mcpTools=0/steering=0
    // → 100% of liveTokens would land in conversation. Seed the session
    // baselines so the breakdown reflects the REAL tool/steering load, capped to
    // the live total (conversation stays >= 0). Tabs with no live usage (empty /
    // Clear Chat) are untouched — they still report 0.
    if (usedTokens > 0 && usage.mcpTools === 0 && usage.steering === 0) {
      const live = Math.floor(usedTokens);
      const mcp = Math.min(this.baselineMcpTools, live);
      usage.mcpTools = mcp;
      usage.steering = Math.min(this.baselineSteering, live - mcp);
    }
  }

  /** SA4E-454 m3 Bug #5: the last REAL usage reported for a tab (undefined when none). */
  getLiveTokens(tabId: string): number | undefined {
    return this.tabUsage.get(tabId)?.liveTokens;
  }

  /**
   * Get the current usage payload for a tab.
   */
  getUsagePayload(tabId: string): ContextUsagePayload {
    const usage = this.getOrCreateUsage(tabId);
    // SA4E-454 m3 Bug #5: live SDK usage wins for the total; the per-tab
    // window wins for the denominator (tabs may run different models).
    const maxTokens = usage.liveMaxTokens ?? this.maxTokens;
    const hasLive = typeof usage.liveTokens === "number";
    const total = hasLive ? usage.liveTokens! : usage.conversation + usage.mcpTools + usage.steering;
    const conversation = hasLive
      ? Math.max(0, usage.liveTokens! - usage.mcpTools - usage.steering)
      : usage.conversation;
    const percentage = this.pctOf(total, maxTokens);
    return {
      tabId,
      conversation: { tokens: conversation, percentage: this.pctOf(conversation, maxTokens) },
      mcpTools: { tokens: usage.mcpTools, percentage: this.pctOf(usage.mcpTools, maxTokens) },
      steering: { tokens: usage.steering, percentage: this.pctOf(usage.steering, maxTokens) },
      total: { tokens: total, percentage, threshold: this.getThreshold(percentage) },
      maxTokens,
    };
  }

  /**
   * Clear usage data for a tab.
   */
  clearTab(tabId: string): void {
    this.tabUsage.delete(tabId);
  }

  /** SA4E-454 m3 review P1: clear EVERY tab (Clear All Chat History). */
  clearAll(): void {
    this.tabUsage.clear();
  }

  private estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
  }

  private pct(tokens: number): number {
    return this.pctOf(tokens, this.maxTokens);
  }

  private pctOf(tokens: number, maxTokens: number): number {
    return maxTokens > 0 ? Math.min(100, Math.round((tokens / maxTokens) * 100)) : 0;
  }

  private getThreshold(percentage: number): ContextThreshold {
    const ratio = percentage / 100;
    if (ratio >= THRESHOLDS.critical) return "full";
    if (ratio >= THRESHOLDS.warning) return "critical";
    if (ratio >= THRESHOLDS.safe) return "warning";
    return "safe";
  }

  private getOrCreateUsage(tabId: string): TabContextUsage {
    let usage = this.tabUsage.get(tabId);
    if (!usage) {
      usage = { conversation: 0, mcpTools: 0, steering: 0 };
      this.tabUsage.set(tabId, usage);
    }
    return usage;
  }
}
