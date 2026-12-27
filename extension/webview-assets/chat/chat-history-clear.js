/**
 * Chat Panel — Clear ALL chat history (SA4E-445).
 *
 * The HOST wiped the persisted state, the engine histories and the session
 * evidence; the webview owns the LAST copy — the tabs + messages it renders
 * and re-saves on every change. Without this the next `chat:saveState` would
 * put the whole transcript back on disk.
 *
 * The panel keeps ONE fresh empty tab so it stays usable (no tab = no way to
 * type a message).
 */
(function () {
  "use strict";
  var S = window.ChatState;
  var vscode = S.vscode;

  S.clearAllHistory = function () {
    S.tabs = [];
    S.messageHistory = [];
    S.tabCounter = 1;
    // SA4E-445 PHẦN 17: the per-tab RUNTIME maps (the working state + the
    // labels of the OLD tabs) belong to the wiped history — they must not
    // survive it (stale entries of dead tab ids).
    if (S.tabRunning) S.tabRunning = {};
    if (S.tabLabel) S.tabLabel = {};
    if (S.dismissFinishedJobs) S.dismissFinishedJobs();
    var fresh = {
      id: crypto.randomUUID(),
      name: "Chat 1",
      messages: [],
      tokenCount: 0,
      maxTokens: S.currentMaxTokens || 128000,
    };
    S.tabs.push(fresh);
    // switchToTab skips the work when the id is already active — force it.
    S.activeTabId = null;
    S.switchToTab(fresh.id);
    S.renderTabBar();
    // Persist the EMPTY state — the old transcript must never come back.
    S.saveStateToDisk();
  };
})();
