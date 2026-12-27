/**
 * ChatPanelProvider — SA4E-445 "clear ALL chat history" wiring.
 * Extracted from ChatPanelProvider.clearAllChatHistory; the host flow itself
 * lives in ../chat-history-clear.ts (read ids → engine → wipe → notify).
 */

import type { PiWorkflowAdapter } from "../../pi-workflow";
import type { ChatStateManager } from "../ChatStateManager";
import type { ContextUsageTracker } from "../context-usage-tracker";
import type { CountedFlags } from "./counted-flags";
import { sendContextUpdateMessage } from "./context-usage";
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
  /** SA4E-454 m3 review P1: Clear All also wipes the usage gauge (→ 0). */
  getTracker?: () => ContextUsageTracker;
  getFlags?: () => CountedFlags;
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
export async function clearProviderChatHistory(deps: ClearHistoryDeps): Promise<ClearChatHistoryResult> {
  // Read the persisted tab ids FIRST (the wipe erases them) — they also name
  // the tracker/flags entries to reset (SA4E-454 m3 review P1).
  const tabIds = await loadPersistedTabIds(deps.stateManager);
  const result = await runClearAllChatHistory({
    getEngine: deps.getEngine,
    getPersistedTabIds: async () => tabIds,
    wipePersistedState: () => deps.stateManager.clearPersistedState(),
    notifyWebview: () => deps.sendToWebview({ type: "chat:clearAllHistory" }),
  });
  resetAllContextUsage(deps, tabIds);
  return result;
}

/** Clear All: wipe every tab's usage + one-shot flags, then gauge each tab to 0. */
function resetAllContextUsage(deps: ClearHistoryDeps, tabIds: string[]): void {
  if (!deps.getTracker || !deps.getFlags) return;
  deps.getTracker().clearAll();
  deps.getFlags().clearAll();
  for (const id of tabIds) {
    sendContextUpdateMessage(deps.sendToWebview, id, deps.getTracker().getUsagePayload(id));
  }
}