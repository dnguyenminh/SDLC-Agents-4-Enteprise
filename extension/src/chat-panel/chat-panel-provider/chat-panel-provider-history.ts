/**
 * ChatPanelProvider — SA4E-445 "clear ALL chat history" wiring.
 * Extracted from ChatPanelProvider.clearAllChatHistory; the host flow itself
 * lives in ../chat-history-clear.ts (read ids → engine → wipe → notify).
 */

import type { PiWorkflowAdapter } from "../../pi-workflow";
import type { ChatStateManager } from "../ChatStateManager";
import {
  clearAllChatHistory as runClearAllChatHistory,
  type ClearChatHistoryResult,
} from "../chat-history-clear";
import type { ChatExtToWebviewMessage } from "../message-protocol";

/** Collaborators the clear-all flow needs from ChatPanelProvider. */
export interface ClearHistoryDeps {
  /** The engine (created on demand — it owns the evidence purge). */
  getEngine: () => PiWorkflowAdapter;
  /** Owns the persisted chat state file (chat-state.json). */
  stateManager: ChatStateManager;
  /** Send a message to the webview. */
  sendToWebview: (msg: ChatExtToWebviewMessage) => void;
}

/** Read the persisted tab ids (they name the session evidence to purge). */
async function loadPersistedTabIds(stateManager: ChatStateManager): Promise<string[]> {
  const { state } = await stateManager.loadChatState();
  return (state?.tabs ?? [])
    .map((tab) => String(tab?.id ?? ""))
    .filter((id) => id.length > 0);
}

/**
 * Clear EVERY trace of the chat history (webview + persisted state + engine
 * + session evidence), in the order chat-history-clear.ts prescribes.
 *
 * @returns the number of cleared tabs.
 */
export function clearProviderChatHistory(deps: ClearHistoryDeps): Promise<ClearChatHistoryResult> {
  return runClearAllChatHistory({
    getEngine: deps.getEngine,
    getPersistedTabIds: () => loadPersistedTabIds(deps.stateManager),
    wipePersistedState: () => deps.stateManager.clearPersistedState(),
    notifyWebview: () => deps.sendToWebview({ type: "chat:clearAllHistory" }),
  });
}