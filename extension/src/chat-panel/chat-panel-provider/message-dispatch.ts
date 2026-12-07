/**
 * ChatPanelProvider — webview message dispatch. Extracted from
 * ChatPanelProvider.routeMessage / handleMessage / the "ready" handshake;
 * dispatch order and behavior are preserved exactly.
 */

import * as vscode from "vscode";
import { debugLog } from "../../debug-logger";
import { ChatWebviewToExtMessage, ChatExtToWebviewMessage } from "../message-protocol";

/** Collaborators the built-in message handling needs from ChatPanelProvider. */
export interface BuiltinMessageDeps {
  saveChatState: (payload: { tabs: unknown[]; activeTabId: string; messageHistory?: string[] }) => void;
}

/**
 * Handle the built-in message types (executeCommand / chat:saveState /
 * chat:debugLog). Returns true when the message was consumed.
 */
export function handleBuiltinChatMessage(msg: ChatWebviewToExtMessage, deps: BuiltinMessageDeps): boolean {
  if ((msg as any).type === "executeCommand" && (msg as any).command) {
    vscode.commands.executeCommand((msg as any).command);
    return true;
  }
  if (msg.type === "chat:saveState") {
    deps.saveChatState(msg.payload);
    return true;
  }
  if ((msg as any).type === "chat:debugLog") {
    debugLog(`[webview] ${(msg as any).text}`);
    return true;
  }
  return false;
}

/** Collaborators the full route dispatch needs from ChatPanelProvider. */
export interface RouteMessageDeps {
  /** SA4E-381/391: remember the tab that started the new turn. */
  noteUserMessage: (tabId: string | undefined) => void;
  saveChatState: (payload: { tabs: unknown[]; activeTabId: string; messageHistory?: string[] }) => void;
  onReady: () => void;
  dispatch: (msg: ChatWebviewToExtMessage) => void;
}

/**
 * Route an incoming webview message: capture the turn tab, consume built-ins,
 * run the "ready" handshake, else dispatch to the MessageHandler.
 *
 * SA4E-381 Issue 1 / SA4E-391 Issue 2: capture the REAL active tab id when a
 * user message starts a new turn — all subsequent stream/tool events in that
 * turn carry originTabId so the receiving tab attributes them correctly. A
 * missing tabId means a legacy/single-tab client (fall back to undefined).
 */
export function routeWebviewMessage(deps: RouteMessageDeps, msg: ChatWebviewToExtMessage): void {
  if (msg.type === "chat:userMessage") {
    deps.noteUserMessage(msg.tabId);
  }
  if (handleBuiltinChatMessage(msg, { saveChatState: deps.saveChatState })) {
    return;
  }
  if (msg.type === "ready") {
    deps.onReady();
    return;
  }
  deps.dispatch(msg);
}

/** Collaborators the "ready" handshake needs from ChatPanelProvider. */
export interface ReadyMessageDeps {
  sendCombinedStatus: () => unknown;
  sendModels: () => unknown;
  restoreChatState: () => unknown;
  sendSteeringInfo: () => void;
  sendAgentsInfo: () => void;
  sendSkillsInfo: () => void;
  runInitialContextUsage: () => unknown;
}

/** The "ready" handshake: status + models + persisted state + info + usage. */
export function handleReadyMessage(deps: ReadyMessageDeps): void {
  void deps.sendCombinedStatus();
  void deps.sendModels();
  void deps.restoreChatState();
  deps.sendSteeringInfo();
  deps.sendAgentsInfo();
  deps.sendSkillsInfo();
  void deps.runInitialContextUsage();
}

/** Collaborators the MessageHandler dispatch needs from ChatPanelProvider. */
export interface HandlerDispatchDeps {
  handle: (msg: ChatWebviewToExtMessage) => Promise<unknown>;
  sendToWebview: (msg: ChatExtToWebviewMessage) => void;
  engineListeners: Set<(msg: ChatExtToWebviewMessage) => void>;
}

/** Dispatch to the MessageHandler; fan handler errors out to webview + listeners. */
export async function dispatchToMessageHandler(deps: HandlerDispatchDeps, msg: ChatWebviewToExtMessage): Promise<void> {
  try {
    await deps.handle(msg);
  } catch (error) {
    const errMsg: ChatExtToWebviewMessage = {
      type: "chat:error", code: "HANDLER_ERROR",
      message: (error as Error).message, retryable: true,
    };
    deps.sendToWebview(errMsg);
    for (const listener of deps.engineListeners) {
      try { listener(errMsg); } catch { /* isolate bad subscriber */ }
    }
  }
}