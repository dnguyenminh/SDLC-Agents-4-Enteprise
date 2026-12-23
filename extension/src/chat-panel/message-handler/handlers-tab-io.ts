/**
 * MessageHandler — the approval/stream + tab-lifecycle + export/tool cases,
 * split out of message-handler.ts (SA4E-454 m3 size limits).
 */
import type { ChatWebviewToExtMessage } from "../message-protocol";
import { exportConversationToFile, copyMessageEntryToClipboard } from "../conversation-export-io";
import { handlePeerTabClosed, registerPeerTabIdentity, renamePeerTabIdentity } from "../../pi-workflow/peer/lifecycle";
import { purgeSessionEvidence } from "../../pi-workflow/session-host/session-evidence-store.js";
import { markPeerCancelled } from "../../pi-workflow/peer/peer-cancel";
import { handleApproval, handleToolApproval, type HandlerCtx } from "./handlers-common";
import { sendContextUpdateMessage } from "../chat-panel-provider/context-usage";

/** The tab/IO cases — returns true when the message was handled. */
export async function handleTabAndIoCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  if (await handleApprovalStreamCase(msg, h)) return true;
  if (await handleTabLifecycleCase(msg, h)) return true;
  return handleExportToolCase(msg, h);
}

/** approvalAction + cancelStream + resumePipeline + clearHistory/startFresh. */
async function handleApprovalStreamCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    case "chat:approvalAction":
      await handleApproval(h, msg.decision, msg.feedback);
      return true;
    case "chat:cancelStream":
      cancelStreamCase(h, (msg as any).tabId);
      return true;
    case "chat:resumePipeline":
      await resumePipelineCase(h, msg.threadId, msg.runId);
      return true;
    case "chat:clearHistory":
    case "chat:startFresh":
      await clearHistoryCase(h, (msg as any).tabId);
      return true;
    default:
      return false;
  }
}

/** tab:create / tab:switch / tab:close / tab:rename. */
async function handleTabLifecycleCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    case "tab:create":
      if (h.onTurnComplete) h.onTurnComplete();
      return true;
    case "tab:switch":
      tabSwitchCase(h, (msg as any).payload.tabId);
      return true;
    case "tab:close":
      tabCloseCase(h, (msg as any).payload?.tabId);
      return true;
    // SA4E-369 round-5 UAT: the registry identity follows the display name
    // (agent-less tabs); agent-driven tabs keep the agent identity.
    case "tab:rename":
      renamePeerTabIdentity((msg as any).payload?.tabId, (msg as any).payload?.newName);
      return true;
    default:
      return false;
  }
}

/** chat:exportConversation + chat:copyMessage + chat:toolApproval. */
async function handleExportToolCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    // SA4E-369: export the conversation / copy a single message for
    // external AI analysis. IO failures surface as a chat:error (the
    // provider's handleMessage catch); save-dialog cancel is silent.
    case "chat:exportConversation":
      await exportConversationCase(h, msg as any);
      return true;
    case "chat:copyMessage":
      await copyMessageEntryToClipboard({ entry: (msg as any).entry });
      return true;
    case "chat:toolApproval":
      handleToolApproval(h, (msg as any).toolId, (msg as any).decision, (msg as any).rememberPattern, (msg as any).scope);
      return true;
    default:
      return false;
  }
}

/** chat:cancelStream — peer-cancel marker + engine cancel + spinner off. */
function cancelStreamCase(h: HandlerCtx, tabId: string | undefined): void {
  if (tabId) markPeerCancelled(tabId); // so the coordinator sees CANCELLED, not UNKNOWN
  h.getEngine().cancel(tabId);
  h.sendToWebview({ type: "chat:workingStatus", working: false, tabId });
  h.sendToWebview({ type: "chat:streamComplete", streamId: "cancelled", nodeId: "user", finalContent: "Cancelled by user", metadata: {}, ...(tabId ? { originTabId: tabId } : {}) } as any);
}

/** chat:resumePipeline — spinner up, resume, spinner down (finally). */
async function resumePipelineCase(h: HandlerCtx, threadId: string, runId?: string): Promise<void> {
  h.sendToWebview({ type: "chat:workingStatus", working: true, label: "Resuming..." });
  try {
    await h.getEngine().resume(threadId);
    await h.getEngine().resumeEngineRunForThread(threadId, runId);
  } finally {
    h.sendToWebview({ type: "chat:workingStatus", working: false });
  }
}

/** chat:clearHistory / chat:startFresh — clear the tab's chat when supported. */
async function clearHistoryCase(h: HandlerCtx, tabId: string | undefined): Promise<void> {
  const id = tabId || h.getEngine().getActiveTabId();
  if (id && typeof (h.getEngine() as any).clearChat === "function") {
    await (h.getEngine() as any).clearChat(id);
  }
  // SA4E-454 m3 review P1: Clear Chat resets the gauge to 0 (not 1,875).
  if (id) resetTabContextUsage(h, id);
}

/** Clear Chat: wipe tracker + flags for the tab, then tell the webview 0 tokens. */
function resetTabContextUsage(h: HandlerCtx, tabId: string): void {
  if (!h.getTracker || !h.getFlags) return;
  h.getTracker().clearTab(tabId);
  h.getFlags().clearTab(tabId);
  sendContextUpdateMessage(h.sendToWebview, tabId, h.getTracker().getUsagePayload(tabId));
}

/** tab:switch — switch the engine tab + register the peer identity (S-01(1) I-1). */
function tabSwitchCase(h: HandlerCtx, tabId: string): void {
  h.getEngine().switchActiveTab(tabId);
  registerPeerTabIdentity(tabId, h.workspaceRoot);
  if (h.onTurnComplete) h.onTurnComplete();
}

/** tab:close — S-01(2) I-8 single cleanup point (deregister + evidence purge). */
function tabCloseCase(h: HandlerCtx, tabId: string | undefined): void {
  handlePeerTabClosed(tabId as string);
  if (tabId) {
    void purgeSessionEvidence(tabId, h.workspaceRoot, (h.getEngine() as any)?.mcpBridge);
    // SA4E-454 m3 review P1: drop the closed tab's usage + flags (no memory leak).
    h.getTracker?.().clearTab(tabId);
    h.getFlags?.().clearTab(tabId);
  }
}

/** chat:exportConversation — markdown/json of one tab. */
async function exportConversationCase(h: HandlerCtx, msg: any): Promise<void> {
  await exportConversationToFile({
    format: msg.format === "json" ? "json" : "markdown",
    tab: msg.tab,
    model: msg.model || h.getCurrentModel(),
    mode: msg.mode || h.getCurrentMode(),
  });
}
