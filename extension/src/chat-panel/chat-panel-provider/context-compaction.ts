/**
 * ChatPanelProvider — per-turn context usage accounting + auto-compaction
 * (SA4E-182 / SA4E-339). Extracted from ChatPanelProvider; behavior,
 * comments and log strings are preserved exactly.
 */

import { debugLog } from "../../debug-logger";
import { PiWorkflowAdapter } from "../../pi-workflow";
import { CompactableSession, SessionMonitor, SessionCompactor, normalizeUsageToFraction, COMPACT_USAGE_THRESHOLD } from "../../pi-agent/session-compactor";
import { ContextUsagePayload } from "../context-usage-tracker";
import type { ContextUsageDeps } from "./context-usage";
import { resolveMaxTokensFromEngine, sendContextUpdateMessage } from "./context-usage";
import { CONTEXT_TIER_16K } from "../../pi-workflow/session-host/window-scaling-policy.js";

/**
 * SA4E-182: Update context token usage after each LLM turn completes.
 * Counts conversation messages, estimates steering + tool tokens.
 * Syncs maxTokens from the resolved model's real context window (SA4E-369:
 * registry first, probe meta.n_ctx fallback, 128000 only as last resort).
 * Sends tab:contextUpdate to webview (which chat-tabsync.js handleContextUpdate handles).
 */
export async function updateContextUsageAfterTurn(deps: ContextUsageDeps): Promise<void> {
  try {
    const engine = deps.peekEngine();
    if (!engine) return;
    const tabId = deps.getTabId();
    const detectedWindow = syncTurnWindow(deps, engine);
    const messages = engine.getChatHistory() || [];
    debugLog(`[ChatPanel] updateContextUsageAfterTurn: ${messages.length} messages, maxTokens=${detectedWindow || "default"}`);
    countTurnMessages(deps, engine, messages, tabId);
    let payload = deps.getTracker().getUsagePayload(tabId);
    payload = await compactIfThreshold(deps, tabId, messages, payload);
    debugLog(`[ChatPanel] context payload: total=${payload.total.tokens}, conv=${payload.conversation.tokens}, mcp=${payload.mcpTools.tokens}, steer=${payload.steering.tokens}`);
    if (isStaleZeroRecount(deps, messages, tabId, payload)) {
      debugLog(`[ChatPanel] updateContextUsageAfterTurn: skip zero overwrite for tab ${tabId} (no messages, no live usage)`);
      return;
    }
    sendContextUpdateMessage(deps.sendToWebview, tabId, payload);
  } catch (err) {
    debugLog(`[ChatPanel] updateContextUsageAfterTurn error (non-fatal): ${(err as Error).message}`);
  }
}

/**
 * SA4E-454 dot 8.1 Muc 2: a zero-total recount with NO live usage and NO
 * messages is a stale recount (worker tab right after a webview reload) —
 * sending it would overwrite the gauge with 0; the webview keeps
 * tab.tokenCount from chat-state.json. Only Clear Chat (handlers-tab-io
 * resetTabContextUsage) is allowed to send a real 0.
 */
function isStaleZeroRecount(deps: ContextUsageDeps, messages: any[], tabId: string, payload: ContextUsagePayload): boolean {
  return messages.length === 0
    && deps.getTracker().getLiveTokens(tabId) === undefined
    && payload.total.tokens === 0;
}

/**
 * SA4E-454 m3 Bug #5: an EMPTY webview history (worker tab / tab switch)
 * must NOT wipe the REAL live usage — keep the tracker's liveTokens.
 * SA4E-454 m3 review P1: an empty history must also NOT conjure the
 * 1,875-token steering estimate — a fresh tab / Clear Chat shows 0 until
 * a real turn (messages > 0) counts steering + tools.
 */
function countTurnMessages(deps: ContextUsageDeps, engine: PiWorkflowAdapter, messages: any[], tabId: string): void {
  if (messages.length > 0) countTurnTokens(deps, engine, messages, tabId);
}

/**
 * SA4E-369: Sync maxTokens from the resolved model's real context window.
 * After the first turn, getModelContextWindow() reports the registry value
 * (e.g., 32768 for llama-server -c 65536 -np 2). Falls back to the probe value
 * only if the registry has none — never the hardcoded 128000 default.
 * Uses the engine the caller already resolved (peekEngine) — no second
 * getOrCreateEngine() lookup, so window + counting always come from ONE engine.
 */
function syncTurnWindow(deps: ContextUsageDeps, engine: PiWorkflowAdapter): number | undefined {
  const maxTokens = resolveMaxTokensFromEngine(engine);
  if (maxTokens) {
    deps.getTracker().setMaxTokens(maxTokens);
  }
  return maxTokens;
}

/** Count conversation tokens, one-shot steering estimate and tool definitions. */
function countTurnTokens(deps: ContextUsageDeps, engine: PiWorkflowAdapter, messages: any[], tabId: string): void {
  // Count conversation tokens from messages
  deps.getTracker().updateFromMessages(
    tabId,
    messages.map((m: any) => ({ content: m.content || "" }))
  );

  countTurnSteeringOnce(deps, tabId);

  // SA4E-182: Count MCP tool definitions (schema sent to LLM on every request).
  // These are constant for the session — count once per TAB after engine has fetched tools.
  if (!deps.getFlags().isToolDefsCounted(tabId)) {
    void engine.listAvailableTools().then((tools: Array<{ name: string; description?: string; inputSchema?: unknown }>) => {
      if (tools.length > 0) { applyToolDefinitionTokens(deps, tabId, tools); }
    }).catch(() => { /* non-fatal */ });
  }
}

/** Apply tool-definition token estimate (schema sent to LLM on every request). */
function applyToolDefinitionTokens(deps: ContextUsageDeps, tabId: string, tools: Array<{ name: string; description?: string; inputSchema?: unknown }>): void {
  const toolText = tools.map((t: any) =>
    `${t.name}: ${t.description || ""} ${JSON.stringify(t.inputSchema || {})}`
  ).join("\n");
  const usage = (deps.getTracker() as any).tabUsage?.get(tabId);
  if (usage) { usage.mcpTools = Math.ceil(toolText.length / 4); }
  deps.getFlags().markToolDefsCounted(tabId);
  debugLog(`[ChatPanel] Tool definitions counted: ${tools.length} tools, ~${Math.ceil(toolText.length / 4)} tokens`);
}

/** Estimate steering tokens on first call — match injectSteering() actual budget. */
function countTurnSteeringOnce(deps: ContextUsageDeps, tabId: string): void {
  // System prompt base (~3500) + MAX_STEERING_CHARS (4000) = 7500 chars
  // SA4E-454 m3 Bug #5: per-tab flag — every tab counts its own steering.
  if (!deps.getFlags().isSteeringCounted(tabId)) {
    deps.getTracker().updateSteeringTokens(tabId, [
      "x".repeat(7500),
    ]);
    deps.getFlags().markSteeringCounted(tabId);
  }
}

/** SA4E-339: Auto-trigger compaction when context usage reaches threshold (TDD F-1 refetch). */
async function compactIfThreshold(deps: ContextUsageDeps, tabId: string, messages: any[], payload: ContextUsagePayload): Promise<ContextUsagePayload> {
  const usageFraction = normalizeUsageToFraction(payload.total.percentage);

  // Guard for small-context models: avoid aggressive compaction loops
  // For windows < 16k, raise threshold to 0.97 and require at least 6 messages
  const maxTokens = payload.maxTokens || 0;
  const isSmallContext = maxTokens > 0 && maxTokens < CONTEXT_TIER_16K;
  const messageThreshold = isSmallContext ? 6 : 2;
  const compactThreshold = isSmallContext ? 0.97 : COMPACT_USAGE_THRESHOLD; // avoid thrashing

  if (
    usageFraction >= compactThreshold &&
    SessionMonitor.shouldCompact(usageFraction) === 'compact' &&
    messages.length > messageThreshold
  ) {
    debugLog(`[ChatPanel] Triggering auto-compaction: usageFraction=${usageFraction}, maxTokens=${maxTokens}, messages=${messages.length}`);
    await applyCompactionAndRecount(deps, tabId, payload.maxTokens, usageFraction, messages);
    // Refetch payload after recount (TDD F-1)
    return deps.getTracker().getUsagePayload(tabId);
  }
  return payload;
}

async function applyCompactionAndRecount(deps: ContextUsageDeps, tabId: string, maxTokens: number, usageFraction: number, messages: any[]): Promise<void> {
  // SA4E-445: scope the KB ingest of compacted history to THIS tab.
  (deps.getCompactor() as any).setSessionId?.(tabId);
  const session = buildCompactableSession(maxTokens, usageFraction, messages);
  const compResult = await deps.getCompactor().compact(session);
  if (compResult.action === "compact" && compResult.session.messages.length > 0) {
    if (typeof (deps.peekEngine() as any).setChatHistory === "function") {
      (deps.peekEngine() as any).setChatHistory(compResult.session.messages);
    }
    deps.getTracker().updateFromMessages(
      tabId,
      compResult.session.messages.map((m: any) => ({ content: m.content || "" }))
    );
    debugLog(`[ChatPanel] Auto-compaction complete: tokensSaved=${compResult.tokensSaved}`);
  }
}

function buildCompactableSession(maxTokens: number, usageFraction: number, messages: any[]): CompactableSession {
  return {
    modelId: "default",
    contextWindow: maxTokens,
    usage: usageFraction,
    messages: messages.map((m: any) => ({
      role: m.role || "user",
      content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
      toolName: m.toolName,
    })),
  };
}
