/**
 * ChatPanelProvider — initial + saved-state context usage reporting (SA4E-182).
 * Extracted from ChatPanelProvider; behavior, comments and log strings
 * are preserved exactly.
 */

import { debugLog } from "../../debug-logger";
import { PiWorkflowAdapter } from "../../pi-workflow";
import { ChatExtToWebviewMessage } from "../message-protocol";
import { ContextUsageTracker, ContextUsagePayload } from "../context-usage-tracker";
import type { SessionCompactor } from "../../pi-agent/session-compactor";
import type { CountedFlags } from "./counted-flags";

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
      breakdown: {
        conversation: payload.conversation.percentage,
        mcpTools: payload.mcpTools.percentage,
        steering: payload.steering.percentage,
      },
      tier,
      modelId,
    },
  });
}

function getTier(maxTokens: number): "small" | "medium" | "large" {
  if (maxTokens <= 16384) return "small";
  if (maxTokens <= 32768) return "medium";
  return "large";
}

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
    console.log(`[ChatPanel] sendInitialContextUsage: steeringCounted=${deps.getFlags().steeringCounted}, total=${payload.total.tokens}, steering=${payload.steering.tokens}`);
    sendContextUpdateMessage(deps.sendToWebview, tabId, payload, deps.getModelId());
  } catch (err) {
    debugLog(`[ChatPanel] sendInitialContextUsage error: ${(err as Error).message}`);
  }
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
  if (!deps.getFlags().steeringCounted) {
    // injectSteering caps at 4000 chars of steering content + system prompt base (~3500 chars)
    const SYSTEM_PROMPT_BASE_CHARS = 3500;
    const MAX_STEERING_CHARS = 4000; // mirrors steering-loader.ts injectSteering budget
    const steeringChars = SYSTEM_PROMPT_BASE_CHARS + MAX_STEERING_CHARS;
    deps.getTracker().updateSteeringTokens(tabId, ["x".repeat(steeringChars)]);
    deps.getFlags().steeringCounted = true;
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

/**
 * SA4E-182: Update context from saved state (triggered by saveChatState debounce).
 * This is the reliable path — fires every time webview saves state after messages change.
 */
export function updateContextUsageFromSavedState(deps: ContextUsageDeps, state: { tabs: unknown[]; activeTabId: string }): void {
  try {
    const tabId = deps.getTabId();
    const tabs = state.tabs as Array<{ id: string; messages?: Array<{ content?: string; role?: string }> }>;
    const activeTab = tabs.find(t => t.id === state.activeTabId) || tabs[0];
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
  if (!deps.getFlags().steeringCounted) {
    deps.getTracker().updateSteeringTokens(tabId, ["x".repeat(7500)]);
    deps.getFlags().steeringCounted = true;
  }
  let payload = deps.getTracker().getUsagePayload(tabId);
  if (payload.mcpTools.tokens === 0) {
    ensureMcpToolTokens(deps, tabId);
    payload = deps.getTracker().getUsagePayload(tabId);
  }
  sendContextUpdateMessage(deps.sendToWebview, tabId, payload, deps.getModelId());
}

/** Sync maxTokens from the resolved model's real context window when available. */
export function syncResolvedWindowIfAny(deps: ContextUsageDeps): void {
  const maxTokens = resolveMaxTokens(deps);
  if (maxTokens) {
    deps.getTracker().setMaxTokens(maxTokens);
  }
}
