/**
 * SA4E-445 — the HOST flow of "clear ALL chat history" (SDLC Chat panel).
 *
 * WHY A DEDICATED FLOW:
 *   the conversation lives in FOUR places, and clearing only ONE of them
 *   leaves the history visible (or resurrects it on the next turn):
 *     1. the WEBVIEW — the tabs + messages it renders;
 *     2. the PERSISTED state (`chat-state.json` in the global storage) — what
 *        `restoreChatState` reads back on the next start;
 *     3. the ENGINE — the per-tab history + the pipeline states' message
 *        lists (the legacy turn path copies them back into the tab history);
 *     4. the SESSION EVIDENCE on disk (`.pi/sessions/<tabId>/`) — the second
 *        copy of the transcript.
 *
 * THE ORDER MATTERS: the persisted tab ids are read BEFORE the wipe (they
 * name the evidence to purge), and the webview is notified LAST (it owns the
 * final write of the empty state).
 */
import type { PiWorkflowAdapter } from '../pi-workflow';

export interface ClearChatHistoryDeps {
  /** The engine (created on demand — it owns the evidence purge). */
  getEngine: () => PiWorkflowAdapter;
  /** The tab ids of the PERSISTED state (the webview's tab list). */
  getPersistedTabIds: () => Promise<string[]>;
  /** Wipe the persisted state file. */
  wipePersistedState: () => void | Promise<void>;
  /** Tell the WEBVIEW to drop its tabs + messages. */
  notifyWebview: () => void;
}

export interface ClearChatHistoryResult {
  /** The tabs whose history + evidence were cleared. */
  tabsCleared: number;
}

/**
 * Clear EVERY trace of the chat history of the SDLC Chat panel.
 *
 * @returns the number of cleared tabs.
 */
export async function clearAllChatHistory(deps: ClearChatHistoryDeps): Promise<ClearChatHistoryResult> {
  // 1. The tab ids BEFORE the wipe — they name the evidence to purge.
  const persistedTabIds = await deps.getPersistedTabIds();
  // 2. The engine: per-tab histories + pipeline message lists + the evidence.
  const engine = deps.getEngine();
  const clearedTabIds = await engine.clearAllChatHistory(persistedTabIds);
  // 3. The persisted state (chat-state.json) — no transcript survives a restart.
  await deps.wipePersistedState();
  // 4. The webview: drop its tabs + messages (it owns the final empty write).
  deps.notifyWebview();
  return { tabsCleared: clearedTabIds.length };
}
