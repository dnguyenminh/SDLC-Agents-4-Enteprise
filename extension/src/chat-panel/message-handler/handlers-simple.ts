/**
 * MessageHandler — the simple switch cases (pick / model / mode / code / agent),
 * split out of message-handler.ts (SA4E-454 m3 size limits).
 */
import type { ChatWebviewToExtMessage } from "../message-protocol";
import { handleNodeClick, handleSelectAgent, type HandlerCtx } from "./handlers-common";
import { updatePeerTabModel } from "../../pi-workflow/peer/lifecycle";

/**
 * chat:setModel — engine model + (EXPLICIT picks only) the peer registry.
 * SA4E-391 (restored SA4E-454 dot 8): ONLY an explicit user pick rewrites the
 * tab's peer-registry model + capabilities. A passive tab-switch
 * (explicit:false) sets the engine model only — it must NOT clobber another
 * tab's picked model in the registry (a switch sending "auto" was wiping a
 * tab's vision capability).
 */
function handleSetModel(msg: Extract<ChatWebviewToExtMessage, { type: "chat:setModel" }>, h: HandlerCtx): void {
  h.setCurrentModel(msg.model);
  if (h.onSetModel) h.onSetModel(msg.model);
  if ((msg as { explicit?: boolean }).explicit !== true) return;
  try {
    const activeTabId = h.getEngine().getActiveTabId();
    if (activeTabId) updatePeerTabModel(activeTabId, msg.model);
  } catch { /* non-fatal — registry update must not break the model pick */ }
}

/** Pick-context + model + mode — returns true when handled. */
export async function handleSimpleCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    case "chat:pickContext":
      if (h.onPickContext) h.onPickContext(msg.contextType);
      return true;
    case "chat:pickAttachment":
      if (h.onPickAttachment) h.onPickAttachment();
      return true;
    case "chat:setModel":
      handleSetModel(msg, h);
      return true;
    case "chat:setMode":
      h.setCurrentMode(msg.mode);
      // Fix J: forward to the approval gate so Autopilot auto-approves
      // non-destructive tools instead of hanging on an invisible prompt.
      h.getEngine().setAutopilotMode(msg.mode);
      return true;
    default:
      return handleCodeAgentCase(msg, h);
  }
}

/** Code insert/apply + graph node + agent switch — returns true when handled. */
async function handleCodeAgentCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    case "chat:applyCode":
      if (h.onApplyCode) h.onApplyCode(msg.code, msg.filePath);
      return true;
    case "chat:insertCode":
      if (h.onInsertCode) h.onInsertCode(msg.code);
      return true;
    case "chat:graphNodeClick":
      handleNodeClick(h, msg.nodeId);
      return true;
    case "chat:selectAgent":
      await handleSelectAgent(h, (msg as any).agentId);
      return true;
    default:
      return false;
  }
}
