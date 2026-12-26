/**
 * ChatPanelProvider — context-usage SHARED pieces (SA4E-454 m3 split of
 * context-usage.ts to respect the 200-line file limit; the public API of
 * context-usage.ts is unchanged — it re-exports everything from here).
 */

import { PiWorkflowAdapter } from "../../pi-workflow";
import { ChatExtToWebviewMessage } from "../message-protocol";
import { ContextUsageTracker, ContextUsagePayload } from "../context-usage-tracker";
import type { SessionCompactor } from "../../pi-agent/session-compactor";
import type { CountedFlags } from "./counted-flags";
import { CONTEXT_TIER_16K, CONTEXT_TIER_32K, withinWindowTier } from "../../pi-workflow/session-host/window-scaling-policy.js";

/** Collaborators the context-usage helpers need from ChatPanelProvider. */
export interface ContextUsageDeps {
  /** Returns the engine, creating it on first use (matches provider.getEngine()). */
  getOrCreateEngine: () => PiWorkflowAdapter;
  /** Returns the engine without creating it (matches plain `this.engine` reads). */
  peekEngine: () => PiWorkflowAdapter | null;
  /** SA4E-370 S3: active tab id for per-tab context accounting. */
  getTabId: () => string;
  getTracker: () => ContextUsageTracker;
  getFlags: () => CountedFlags;
  /** SA4E-339: compactor used by the per-turn auto-compaction path. */
  getCompactor: () => SessionCompactor;
  sendToWebview: (msg: ChatExtToWebviewMessage) => void;
  /** SA4E-454 1C: get current model ID for context notice dismiss storage. */
  getModelId: () => string;
}

/**
 * SA4E-454 UI fix: the percentage + REAL token breakdown of one usage payload.
 * `breakdownTokens` lets the webview show "3.5K (3%)" instead of a bare "0%"
 * when a slice is < 0.5% of a big window.
 */
function contextBreakdown(payload: ContextUsagePayload): {
  breakdown: { conversation: number; mcpTools: number; steering: number };
  breakdownTokens: { conversation: number; mcpTools: number; steering: number };
} {
  return {
    breakdown: { conversation: payload.conversation.percentage, mcpTools: payload.mcpTools.percentage, steering: payload.steering.percentage },
    breakdownTokens: { conversation: payload.conversation.tokens, mcpTools: payload.mcpTools.tokens, steering: payload.steering.tokens },
  };
}

/** Send the shared tab:contextUpdate message to the webview. */
export function sendContextUpdateMessage(
  sendToWebview: (msg: ChatExtToWebviewMessage) => void,
  tabId: string,
  payload: ContextUsagePayload,
  modelId?: string
): void {
  const tier = getTier(payload.maxTokens);
  sendToWebview({
    type: "tab:contextUpdate",
    payload: {
      tabId,
      tokenCount: payload.total.tokens,
      maxTokens: payload.maxTokens,
      percentage: payload.total.percentage,
      threshold: payload.total.threshold,
      ...contextBreakdown(payload),
      tier,
      modelId,
    },
  });
}

export function getTier(maxTokens: number): "small" | "medium" | "large" {
  if (withinWindowTier(maxTokens, CONTEXT_TIER_16K)) return "small";
  if (withinWindowTier(maxTokens, CONTEXT_TIER_32K)) return "medium";
  return "large";
}

/**
 * SA4E-454 m3 review P1 (Bug #5 đứt dây vào tracker): a LIVE `tab:contextUpdate`
 * (NO `breakdown` — emitted by contextUsageSink / peer:context on every
 * message_end) must feed the tracker BEFORE reaching the webview — else
 * tab:switch / after-turn recount overwrites the REAL usage (31,714) with
 * the chars/4 estimate (1,875). Estimated payloads (with breakdown) are skipped.
 */
/**
 * SA4E-454 UI fix: stamp the tracker's REAL breakdown (tokens + percentages)
 * onto a live payload so even a subagent's `peer:context` carries the full
 * split to the webview — no more "MCP tools: 0%". Mutates `p` in place;
 * `sendToWebview` forwards this same msg right after the call.
 */
function enrichLiveBreakdown(tracker: ContextUsageTracker, p: any, tabId: string): void {
  const u = tracker.getUsagePayload(tabId);
  p.breakdown = { conversation: u.conversation.percentage, mcpTools: u.mcpTools.percentage, steering: u.steering.percentage };
  p.breakdownTokens = { conversation: u.conversation.tokens, mcpTools: u.mcpTools.tokens, steering: u.steering.tokens };
}

export function recordLiveContextUpdate(tracker: ContextUsageTracker, msg: { type?: string; payload?: any }): void {
  const p = msg?.payload;
  if (msg?.type !== "tab:contextUpdate" || !p || p.breakdown) return;
  if (typeof p.tabId !== "string" || !p.tabId) return;
  if (typeof p.tokenCount !== "number" || !(p.tokenCount > 0)) return;
  const max = typeof p.maxTokens === "number" && p.maxTokens > 0 ? p.maxTokens : undefined;
  tracker.updateFromLiveUsage(p.tabId, p.tokenCount, max);
  enrichLiveBreakdown(tracker, p, p.tabId);
}

/**
 * SA4E-369: resolve maxTokens from registry first, probe meta.n_ctx fallback,
 * undefined when provider is unreachable (hardcoded 128000 is never a source).
 */
export function resolveMaxTokensFromEngine(engine: PiWorkflowAdapter): number | undefined {
  const registryWindow = engine.getModelContextWindow?.();
  if (typeof registryWindow === "number" && registryWindow > 0) {
    return Math.floor(registryWindow);
  }
  const probeWindow = engine.getDetectedContextWindow?.();
  return typeof probeWindow === "number" && probeWindow > 0 ? Math.floor(probeWindow) : undefined;
}

export function resolveMaxTokens(deps: ContextUsageDeps): number | undefined {
  return resolveMaxTokensFromEngine(deps.getOrCreateEngine());
}
