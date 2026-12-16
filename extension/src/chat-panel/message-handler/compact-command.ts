/**
 * SA4E-454 m3 Bug #6 — the `/compact` slash command (context compaction).
 *
 * UAT: typing `/compact` used to be sent to the LLM as a plain message.
 * Now it is intercepted BEFORE the turn path and drives the REAL compaction:
 * the Pi SDK `AgentSession.compact(customInstructions)` of the tab's live
 * session host, with a `SessionCompactor` fallback on the engine history
 * when no live host exists. Never crashes — every failure path reports a
 * clear notice block + clears the spinner.
 */
import { debugLog } from "../../debug-logger";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import type { ChatExtToWebviewMessage } from "../message-protocol";
import type { ContextUsageTracker } from "../context-usage-tracker";
import { SessionCompactor } from "../../pi-agent/session-compactor";
import { getSessionHost } from "../../pi-workflow/session-host/registry";
import { sendContextUpdateMessage } from "../chat-panel-provider/context-usage";

/** Collaborators the /compact handler needs (all optional except the core). */
export interface CompactCommandDeps {
  workspaceRoot: string;
  getEngine: () => PiWorkflowAdapter;
  sendToWebview: (msg: ChatExtToWebviewMessage) => void;
  getTracker?: () => ContextUsageTracker;
  getMaxTokens?: () => number | undefined;
}

/** `/compact` + optional instructions — null when the text is NOT the command. */
export function parseCompactCommand(text: string): string | null {
  const m = /^\/compact\b\s*([\s\S]*)$/.exec((text || "").trim());
  return m ? (m[1] || "").trim() : null;
}

/** The notice body of one /compact result (dot 8.5 Muc 2 — the in/out header). */
function compactNotice(
  before: number | undefined, after: number | undefined, error?: string, summary?: string,
): string {
  if (error) return `🗜️ /compact không thực hiện được: ${error}`;
  const inK = `${Math.round((before ?? 0) / 100) / 10}K`;
  const outK = `${Math.round((after ?? 0) / 100) / 10}K`;
  const header = `Compaction · ${inK} in · ${outK} out`;
  if (summary) return `🗜️ ${header}\n\n${summary}`;
  if (typeof before === "number" && typeof after === "number" && before - after > 0) {
    return `🗜️ ${header} — tiết kiệm ${(before - after).toLocaleString()} tokens.`;
  }
  return `🗜️ ${header} — ${after?.toLocaleString() ?? "?"} tokens hiện tại.`;
}

/** Render the result notice as a system block in the tab + refresh the gauge. */
function reportCompact(
  deps: CompactCommandDeps, tabId: string,
  before: number | undefined, after: number | undefined, error?: string, summary?: string,
): void {
  const maxTokens = deps.getMaxTokens?.() || 128000;
  if (typeof after === "number" && after > 0 && deps.getTracker) {
    deps.getTracker()!.updateFromLiveUsage(tabId, after, maxTokens);
    sendContextUpdateMessage(deps.sendToWebview, tabId, deps.getTracker()!.getUsagePayload(tabId));
  }
  deps.sendToWebview({
    type: "chat:streamComplete",
    streamId: `compact-${tabId}-${Date.now()}`,
    nodeId: "system",
    finalContent: compactNotice(before, after, error, summary),
    metadata: { compact: true },
    originTabId: tabId,
  } as ChatExtToWebviewMessage);
}

/** The live-host path: `AgentSession.compact()` + the full summary report. */
async function compactViaHost(
  deps: CompactCommandDeps, tabId: string, instructions: string,
  host: NonNullable<Awaited<ReturnType<typeof getSessionHost>>>,
): Promise<void> {
  const res = await host.compact?.(instructions || undefined);
  // SA4E-454 dot 8.5 Muc 2: the FULL 7-section summary + the in/out header.
  reportCompact(deps, tabId, res?.tokensBefore, res?.tokensAfter, undefined, res?.summary);
}

/**
 * Run the `/compact` command for one tab. Returns true when the text WAS the
 * command (the caller must NOT forward it to the LLM as a normal message).
 */
export async function tryHandleCompactCommand(
  text: string, tabId: string | undefined, deps: CompactCommandDeps,
): Promise<boolean> {
  const instructions = parseCompactCommand(text);
  if (instructions === null) return false;
  const engine = deps.getEngine();
  const activeTabId = tabId || engine.getActiveTabId();
  deps.sendToWebview({ type: "chat:workingStatus", working: true, label: "🗜️ Đang nén ngữ cảnh (compacting context)…", tabId: activeTabId });
  try {
    const host = await getSessionHost(deps.workspaceRoot, activeTabId);
    if (host?.compact) await compactViaHost(deps, activeTabId, instructions, host);
    else await compactViaFallback(deps, activeTabId, instructions);
  } catch (err) {
    debugLog(`/compact error: ${(err as Error).message}`);
    reportCompact(deps, activeTabId, undefined, undefined, (err as Error).message);
  } finally {
    deps.sendToWebview({ type: "chat:workingStatus", working: false, tabId: activeTabId });
  }
  return true;
}
type HistoryMessage = { role?: string; content?: unknown; toolName?: string };

function historyOf(deps: CompactCommandDeps): HistoryMessage[] {
  const engine = deps.getEngine();
  return (engine.getChatHistory?.() || []) as HistoryMessage[];
}

function tokenEstimate(messages: Array<{ content?: unknown }>): number {
  return Math.ceil(messages.reduce((n, m) => n + String(m.content ?? "").length, 0) / 4);
}

/** Build the compactor session view of the engine history (usage forced to compact). */
function fallbackSessionOf(history: HistoryMessage[], maxTokens: number): Parameters<SessionCompactor["compact"]>[0] {
  return {
    modelId: "default",
    contextWindow: maxTokens,
    usage: 1, // force the compact action on the manual path
    messages: history.map((m) => ({
      role: (m.role || "user") as "user",
      content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      toolName: m.toolName,
    })),
  } as Parameters<SessionCompactor["compact"]>[0];
}

/** Fallback: compact the engine history via SessionCompactor (no live host). */
async function compactViaFallback(deps: CompactCommandDeps, tabId: string, instructions: string): Promise<void> {
  const engine = deps.getEngine();
  const history = historyOf(deps);
  if (history.length < 2) {
    reportCompact(deps, tabId, undefined, undefined, "lịch sử quá ngắn — chưa có gì để nén");
    return;
  }
  const maxTokens = deps.getMaxTokens?.() || 128000;
  const compactor = new SessionCompactor(undefined, { workspaceRoot: deps.workspaceRoot });
  compactor.setSessionId(tabId);
  const before = tokenEstimate(history);
  const res = await compactor.compact(fallbackSessionOf(history, maxTokens));
  applyCompactedHistory(engine, res, tabId);
  debugLog(`[MessageHandler] /compact fallback: ${before} → ${tokenEstimate(res.session.messages)} tokens (instructions=${instructions || "none"})`);
  reportCompact(deps, tabId, before, tokenEstimate(res.session.messages));
}

/** Write the compacted history back to the engine when compaction happened. */
function applyCompactedHistory(engine: PiWorkflowAdapter, res: { action: string; session: { messages: unknown[] } }, tabId: string): void {
  if (res.action === "compact" && res.session.messages.length > 0 && typeof (engine as any).setChatHistory === "function") {
    (engine as any).setChatHistory(res.session.messages, tabId);
  }
}
