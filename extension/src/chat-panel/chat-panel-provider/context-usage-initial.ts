/**
 * ChatPanelProvider — INITIAL + window-detection context usage (SA4E-182 /
 * SA4E-369). Split out of context-usage.ts (200-line limit). Behavior, comments
 * and log strings are preserved exactly.
 */

import { debugLog } from "../../debug-logger";
import {
  sendContextUpdateMessage,
  resolveMaxTokensFromEngine,
  resolveMaxTokens,
  type ContextUsageDeps,
} from "./context-usage-shared";

/**
 * SA4E-182: Send initial context usage on panel load.
 * Reads steering files from disk + estimates MCP tool definitions.
 * Syncs maxTokens from the resolved model's real context window (SA4E-369).
 */
export async function sendInitialContextUsage(deps: ContextUsageDeps): Promise<void> {
  const tabId = deps.getTabId();
  try {
    await detectInitialContextWindow(deps);
    countInitialSteeringTokens(deps, tabId);

    // 2. Count MCP + VS Code tool definitions via engine's McpBridge
    await countMcpToolTokens(deps, tabId);

    // 3. Send to webview
    const payload = deps.getTracker().getUsagePayload(tabId);
    console.log(`[ChatPanel] sendInitialContextUsage: steeringCounted=${deps.getFlags().isSteeringCounted(tabId)}, total=${payload.total.tokens}, steering=${payload.steering.tokens}`);
    sendContextUpdateMessage(deps.sendToWebview, tabId, payload, deps.getModelId());
  } catch (err) {
    debugLog(`[ChatPanel] sendInitialContextUsage error: ${(err as Error).message}`);
  }
}

/**
 * SA4E-369 + DEFECT-CHAT16K-07: eager one-time sync on panel open. Triggers
 * detectContextWindowEarly() when neither registry nor probe is populated yet
 * so maxTokens reflects the real provider window (e.g. 16384) from Turn 1.
 */
export async function detectInitialContextWindow(deps: ContextUsageDeps): Promise<void> {
  let maxTokens = resolveMaxTokens(deps);
  if (!maxTokens) {
    try { await deps.getOrCreateEngine().detectContextWindowEarly?.(); } catch { /* fail-open */ }
    maxTokens = resolveMaxTokens(deps);
  }
  if (maxTokens) {
    deps.getTracker().setMaxTokens(maxTokens);
  }
}

/**
 * DEFECT-CHAT16K-07: sync detectedContextWindow into ContextUsageTracker
 * immediately when detectContextWindowEarly() completes (before/during Turn 1).
 */
export function syncDetectedContextWindow(deps: ContextUsageDeps, detected?: number): number | undefined {
  const engine = deps.peekEngine();
  const resolved = engine ? resolveMaxTokensFromEngine(engine) : undefined;
  const maxTokens = resolved ?? (typeof detected === "number" && detected > 0 ? Math.floor(detected) : undefined);
  if (!maxTokens) return undefined;
  const tracker = deps.getTracker();
  const tabId = deps.getTabId();
  const prev = tracker.getUsagePayload(tabId).maxTokens;
  tracker.setMaxTokens(maxTokens);
  if (prev !== maxTokens) {
    sendContextUpdateMessage(deps.sendToWebview, tabId, tracker.getUsagePayload(tabId), deps.getModelId());
  }
  return maxTokens;
}

/**
 * 1. Count steering tokens — match actual injectSteering() budget (MAX_STEERING_CHARS=4000)
 * Plus base system prompt + agent instructions overhead
 */
function countInitialSteeringTokens(deps: ContextUsageDeps, tabId: string): void {
  // SA4E-454 m3 Bug #5: per-tab flag — every tab counts its own steering.
  if (!deps.getFlags().isSteeringCounted(tabId)) {
    // injectSteering caps at 4000 chars of steering content + system prompt base (~3500 chars)
    const SYSTEM_PROMPT_BASE_CHARS = 3500;
    const MAX_STEERING_CHARS = 4000; // mirrors steering-loader.ts injectSteering budget
    const steeringChars = SYSTEM_PROMPT_BASE_CHARS + MAX_STEERING_CHARS;
    deps.getTracker().updateSteeringTokens(tabId, ["x".repeat(steeringChars)]);
    deps.getFlags().markSteeringCounted(tabId);
  }
}

/**
 * Baseline fallback for active tool loadout definitions (5 Core 16K tools + Discovery tools):
 * ~7,400 chars, ~1,850 tokens, ~11% of 16K context.
 */
export const BASELINE_MCP_TOOL_CHARS = 7400;
export const BASELINE_MCP_TOOL_TOKENS = 1850;

/**
 * Ensure mcpTools token count has at least baseline fallback definitions (~1,850 tokens).
 * Called when bridge returns empty, throws error, or when restoring saved state.
 */
export function ensureMcpToolTokens(deps: ContextUsageDeps, tabId: string): void {
  const current = deps.getTracker().getUsagePayload(tabId);
  if (current.mcpTools.tokens === 0) {
    deps.getTracker().addToolTokens(tabId, "x".repeat(BASELINE_MCP_TOOL_CHARS));
    debugLog(`[ChatPanel] MCP tools baseline fallback applied: ~${BASELINE_MCP_TOOL_TOKENS} tokens`);
  }
}

/** 2. Count MCP + VS Code tool definitions via engine's McpBridge (once per session). */
export async function countMcpToolTokens(deps: ContextUsageDeps, tabId: string): Promise<void> {
  try {
    const engine = deps.getOrCreateEngine();
    const tools = await engine.listAvailableTools();
    if (tools && tools.length > 0) {
      // Build tool text matching what LLM actually receives (name + description + schema)
      const toolText = tools.map((t: any) =>
        `${t.name}: ${t.description || ""} ${JSON.stringify(t.inputSchema || {})}`
      ).join("\n");
      deps.getTracker().addToolTokens(tabId, toolText);
      debugLog(`[ChatPanel] MCP tools counted: ${tools.length} tools, ~${Math.ceil(toolText.length / 4)} tokens`);
    } else {
      ensureMcpToolTokens(deps, tabId);
    }
  } catch (err) {
    debugLog(`[ChatPanel] MCP tool counting failed (non-fatal): ${(err as Error).message}`);
    ensureMcpToolTokens(deps, tabId);
  }
}
