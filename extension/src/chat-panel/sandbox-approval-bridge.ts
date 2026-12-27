/**
 * Routes `sandbox_exec` DANGEROUS_ARG_FORBIDDEN approvals into the CHAT (an
 * inline card in the tab that runs the turn) instead of an IDE modal dialog.
 * Same loop as the other tool gates: chat:toolApprovalPending (+ `detail`) →
 * card → chat:toolApproval (+ `scope`: once / session / workspace / global / deny).
 */
import type * as vscode from "vscode";
import type { ChatExtToWebviewMessage } from "./message-protocol";
import {
  onSandboxApprovalPending, resolveSandboxApproval, setSandboxApprovalStore,
} from "../pi-workflow/session-host/sandbox-approval-broker";
import { sandboxApprovalDetail } from "../pi-workflow/session-host/sandbox-approval-preview";
import { toApprovalScope, type SandboxApprovalScope } from "../pi-workflow/session-host/sandbox-approval-types";
import { createMementoApprovalStore } from "./sandbox-approval-store";
import { debugError } from "../debug-logger";

type SendToWebview = (msg: ChatExtToWebviewMessage) => void;

/** Single-slot subscription: the latest panel wins (no stacked listeners). */
let active: { send: SendToWebview; unsub: () => void } | undefined;

/** Install the workspace / all-workspaces allowance store (VS Code Mementos). */
export function installSandboxApprovalStore(workspaceState?: vscode.Memento, globalState?: vscode.Memento): void {
  setSandboxApprovalStore(createMementoApprovalStore(workspaceState, globalState));
}

/** Forward every pending sandbox approval to the webview as an inline card. */
export function wireSandboxApprovalBridge(sendToWebview: SendToWebview): void {
  if (active?.send === sendToWebview) return;
  active?.unsub();
  const unsub = onSandboxApprovalPending((req) => {
    sendToWebview({
      type: "chat:toolApprovalPending",
      toolId: req.toolId,
      // SA4E-445: tool approvals carry the concrete tool name; sandbox keeps sandbox_exec.
      toolName: req.displayToolName ?? "sandbox_exec",
      ...(req.tabId ? { originTabId: req.tabId } : {}),
      detail: sandboxApprovalDetail(req.info),
    } as ChatExtToWebviewMessage);
  });
  active = { send: sendToWebview, unsub };
}

/** The working-bar label after an answer. */
const SCOPE_LABEL: Record<SandboxApprovalScope, string> = {
  once: "Allowed once — running command...",
  session: "Allowed for this chat session — running command...",
  workspace: "Allowed in this workspace — running command...",
  global: "Allowed in all workspaces — running command...",
  deny: "Denied — continuing...",
};

/**
 * Resolve the webview answer when the sandbox broker owns `toolId`.
 * @returns true when handled here (the peer / legacy gates are skipped)
 */
export function tryResolveSandboxApproval(sendToWebview: SendToWebview, toolId: string, decision: string, rawScope?: unknown): boolean {
  try {
    const scope = toApprovalScope(rawScope, decision);
    if (!resolveSandboxApproval(toolId, scope)) return false;
    sendToWebview({ type: "chat:workingStatus", working: true, label: SCOPE_LABEL[scope] });
    return true;
  } catch (err) {
    debugError(`[sandbox_exec] approval resolve failed for ${toolId}`, err as Error);
    return false;
  }
}
