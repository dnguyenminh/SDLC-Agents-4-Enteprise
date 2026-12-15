/**
 * ChatPanelProvider — context usage reporting (SA4E-182).
 *
 * SA4E-454 m3: split into context-usage-shared.ts (deps + send + window
 * resolution) and context-usage-initial.ts (panel-load counting). This file
 * keeps the SAVED-STATE path and re-exports the whole public surface so every
 * existing import keeps working unchanged.
 */

import { ContextUsageDeps, resolveMaxTokens, sendContextUpdateMessage } from "./context-usage-shared";
import { ensureMcpToolTokens } from "./context-usage-initial";

export {
  sendContextUpdateMessage,
  recordLiveContextUpdate,
  resolveMaxTokensFromEngine,
  resolveMaxTokens,
  getTier,
  type ContextUsageDeps,
} from "./context-usage-shared";
export {
  sendInitialContextUsage,
  detectInitialContextWindow,
  syncDetectedContextWindow,
  ensureMcpToolTokens,
  countMcpToolTokens,
  BASELINE_MCP_TOOL_CHARS,
  BASELINE_MCP_TOOL_TOKENS,
} from "./context-usage-initial";

/**
 * SA4E-182: Update context from saved state (triggered by saveChatState debounce).
 * This is the reliable path — fires every time webview saves state after messages change.
 */
export function updateContextUsageFromSavedState(deps: ContextUsageDeps, state: { tabs: unknown[]; activeTabId: string }): void {
  try {
    const tabId = deps.getTabId();
    const tabs = state.tabs as Array<{ id: string; messages?: Array<{ content?: string; role?: string }> }>;
    const activeTab = tabs.find(t => t.id === state.activeTabId) || tabs[0];
    // SA4E-454 m3 Bug #5: an empty history must NOT wipe the live usage — the
    // early return keeps the tracker's real liveTokens for this tab.
    if (!activeTab?.messages || activeTab.messages.length === 0) return;

    // Count conversation tokens
    deps.getTracker().updateFromMessages(
      tabId,
      activeTab.messages.map(m => ({ content: m.content || "" }))
    );

    finishSavedStateUsage(deps, tabId);
  } catch {
    // Non-fatal
  }
}

/** Sync maxTokens + one-shot steering estimate, then send the tab:contextUpdate. */
export function finishSavedStateUsage(deps: ContextUsageDeps, tabId: string): void {
  syncResolvedWindowIfAny(deps);
  // SA4E-454 m3 Bug #5: per-tab flag (was a single global → only the first tab counted).
  if (!deps.getFlags().isSteeringCounted(tabId)) {
    deps.getTracker().updateSteeringTokens(tabId, ["x".repeat(7500)]);
    deps.getFlags().markSteeringCounted(tabId);
  }
  let payload = deps.getTracker().getUsagePayload(tabId);
  if (payload.mcpTools.tokens === 0) {
    payload = withBaselineMcpTokens(deps, tabId);
  }
  sendContextUpdateMessage(deps.sendToWebview, tabId, payload, deps.getModelId());
}

/** Apply the MCP baseline fallback when no tool definitions were counted yet. */
function withBaselineMcpTokens(deps: ContextUsageDeps, tabId: string) {
  ensureMcpToolTokens(deps, tabId);
  return deps.getTracker().getUsagePayload(tabId);
}

/** Sync maxTokens from the resolved model's real context window when available. */
export function syncResolvedWindowIfAny(deps: ContextUsageDeps): void {
  const maxTokens = resolveMaxTokens(deps);
  if (maxTokens) {
    deps.getTracker().setMaxTokens(maxTokens);
  }
}
