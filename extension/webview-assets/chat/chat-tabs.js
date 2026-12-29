/**
 * Chat Panel — Tab Model & Bar Rendering (KSA-240)
 * Tab create/switch/close/rename + tab bar DOM rendering.
 * Reads/writes window.ChatState (tabs, activeTabId, messages area).
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var messagesEl = S.messagesEl;
  var welcomeEl = S.welcomeEl;
  var tabBar = S.tabBar;
  var tabAddBtn = S.tabAddBtn;

  // SA4E-445: SOFT-close model — a closed tab keeps its messages (archived)
  // and can be reopened via a nav link.
  // SA4E-454 dot 8.1 Muc 3: master-detail — the TAB BAR shows ROOT tabs only;
  // subagent (worker) tabs live in the Left Subagent Rail. MAX_TABS therefore
  // counts root tabs (`!parentTabId && !archived`) only.
  S.isTabVisible = function (tab) { return !!tab && !tab.archived; };
  S.isRootTab = function (tab) { return !!tab && !tab.parentTabId && !tab.archived; };
  S.visibleTabCount = function () {
    var n = 0;
    for (var i = 0; i < S.tabs.length; i++) { if (S.isRootTab(S.tabs[i])) n++; }
    return n;
  };
  S.firstVisibleTabId = function () {
    for (var i = 0; i < S.tabs.length; i++) { if (S.isRootTab(S.tabs[i])) return S.tabs[i].id; }
    return null;
  };
  S.rootTabIds = function () {
    var out = [];
    for (var i = 0; i < S.tabs.length; i++) { if (S.isRootTab(S.tabs[i])) out.push(S.tabs[i].id); }
    return out;
  };

  S.createNewTab = function () {
    if (S.visibleTabCount() >= S.MAX_TABS) return;
    S.tabCounter++;
    // SA4E-391: a new tab INHERITS the current tab's model (not "auto"), so the
    // user's model choice carries over consistently instead of resetting to a
    // server-routed default they can't see.
    var inheritedModel = (S.currentModel && S.currentModel !== "auto") ? S.currentModel : undefined;
    // SA4E-454 dot 8.5 Muc 7: inherit the REAL window (the active tab's, else
    // the last contextUpdate's) — the hard `128000` default lied "0 / 128K".
    var active = S.getTab(S.activeTabId);
    var inheritedMax = (active && active.maxTokens) || S.currentMaxTokens || 0;
    var newTab = { id: crypto.randomUUID(), name: "Chat " + S.tabCounter, messages: [], tokenCount: 0, maxTokens: inheritedMax, model: inheritedModel };
    S.tabs.push(newTab);
    S.switchToTab(newTab.id);
    S.renderTabBar();
    S.saveStateToDisk();
    // SA4E-369: carry the new tab's id + name so the host registers it as a
    // peer immediately. SA4E-391: also carry the inherited model so the new
    // tab's peer capability (e.g. vision) is set from the start.
    vscode.postMessage({ type: "tab:create", payload: { tabId: newTab.id, name: newTab.name, model: inheritedModel } });
  };

/**
 * SA4E-454 UI Polish — the run/scope metadata helpers of `createTabFromHost`.
 * A subagent tab is grouped in the rail by the CHAT TURN that spawned it, so it
 * carries the turn's prompt + time + the assigned scope (see chat-subagent-runs).
 */
/** Strip a leading slash-command (`/sm-agent`, `/qa`) from a prompt. */
function stripCommandPrefix(text) {
  return String(text == null ? "" : text).replace(/^\s*\/[a-z][a-z0-9-]*\s*/i, "").trim();
}
/** The prompt truncated to `max` chars (+ `…`), "" when there is nothing. */
function shortPrompt(text, max) {
  var t = stripCommandPrefix(text);
  if (!t) return "";
  return t.length > max ? t.substring(0, max) + "…" : t;
}
/** The readable scope (the part after `→`, the `#files=…` list removed). */
function scopeLabelOf(payload) {
  var raw = String(payload.title || payload.scope || "");
  if (!raw) return "";
  var after = raw.indexOf("→") >= 0 ? raw.slice(raw.indexOf("→") + 1).trim() : raw.trim();
  return after.replace(/#files=.*$/, "").trim();
}
/** The 1-based ordinal of the latest user message of a parent tab (0 = none). */
function latestUserTurn(parentMsgs) {
  var idx = -1;
  for (var i = parentMsgs.length - 1; i >= 0; i--) {
    if (parentMsgs[i] && parentMsgs[i].role === "user") { idx = i; break; }
  }
  if (idx < 0) return 0;
  var n = 0;
  for (var j = 0; j <= idx; j++) {
    if (parentMsgs[j] && parentMsgs[j].role === "user") n++;
  }
  return n;
}

/**
 * SA4E-445 — create a tab on behalf of the EXTENSION (peer_spawn_tab with
 * headless:false). The tab id is generated host-side so the peer registry and
 * the webview agree on it. Does NOT switch focus (workers run in background).
 */
/**
 * SA4E-454 m3 Bug #2 — soft-archive the OLDEST finished worker tab of the
 * same parent (tabs are in creation order). History is kept (archived tabs
 * stay reachable via the "⚡ child →" nav link). Returns the archived tab
 * id, or null when every sibling worker is still running / active.
 */
S.createTabFromHost = function (msg) {
  var payload = (msg && msg.payload) || {};
  var tabId = payload.tabId;
  if (tabId && S.getTab(tabId)) return;
  var parentTabId = payload.parentTabId || null;
  // SA4E-454 dot 8.1 Muc 3: MAX_TABS counts ROOT tabs only — worker tabs are
  // never capped (they live in the subagent rail, not the tab bar). Only a
  // parent-less host tab is refused at the cap.
  if (!parentTabId && S.visibleTabCount() >= S.MAX_TABS) return;
  var parentTab = parentTabId ? S.getTab(parentTabId) : null;
  var title = String(payload.title || payload.name || payload.role || "Worker").substring(0, 30);
  // SA4E-454 UI Polish: the run (chat-turn) metadata + the assigned scope.
  var parentMsgs = (parentTab && parentTab.messages) || [];
  var turnIndex = latestUserTurn(parentMsgs);
  var lastUser = null;
  for (var mi = parentMsgs.length - 1; mi >= 0; mi--) {
    if (parentMsgs[mi] && parentMsgs[mi].role === "user") { lastUser = parentMsgs[mi]; break; }
  }
  var runKey = (parentTabId || "root") + "::" + turnIndex;
  var runTimestamp = payload.runTimestamp || (lastUser && lastUser.timestamp) || new Date().toISOString();
  var runPrompt = shortPrompt(lastUser && lastUser.content, 36) || (parentTab && parentTab.name) || "Lần chat";
  var runPromptFull = shortPrompt(lastUser && lastUser.content, 160) || runPrompt;
  var newTab = {
    id: tabId || crypto.randomUUID(),
    name: title,
    messages: [],
    tokenCount: 0,
    // SA4E-454 dot 8.5 Muc 7: a spawned tab INHERITS the parent's window+model
    // (the hard 128000 default showed "0 / 128K" + a WRONG model name).
    // SA4E-454 dot 8.6 Muc 5: an empty model falls back to the ACTIVE model
    // (never the stale default label — the worker tab showed Bonsai-8B while
    // the worker really ran qwen-text).
    maxTokens: payload.maxTokens || (parentTab && parentTab.maxTokens) || S.currentMaxTokens || 0,
    model: payload.model || (parentTab && parentTab.model)
      || (S.currentModel && S.currentModel !== "auto" ? S.currentModel : undefined),
    // SA4E-445: parent (caller) tab id — enables the "back to parent" link.
    parentTabId: parentTabId,
    // SA4E-454 dot 8.1 Muc 3: subagent-rail fields (forwarded from the host).
    role: payload.role,
    round: typeof payload.round === "number" ? payload.round : undefined,
    isVerifier: payload.isVerifier === true,
    subagentStatus: "pending",
    toolCount: 0,
    // SA4E-454 UI Polish: the run (chat-turn) grouping + the scope label.
    runKey: runKey,
    runTimestamp: runTimestamp,
    runPrompt: runPrompt,
    runPromptFull: runPromptFull,
    scopeLabel: scopeLabelOf(payload),
    scopeFull: String(payload.title || payload.scope || ""),
    createdAt: new Date().toISOString()
  };
  S.tabs.push(newTab);

  // SA4E-445: two-way nav links (opencode-style).
  //  - Child transcript gets a "← parent" link at the top.
  //  - Parent transcript gets a "⚡ child →" link the user can click to jump in.
  if (parentTab && S.appendBlock) {
    S.appendBlock(newTab.id, {
      role: "agent-link", direction: "parent", agentTabId: parentTab.id,
      label: "\u2190 " + parentTab.name
    });
    S.appendBlock(parentTab.id, {
      role: "agent-link", direction: "child", agentTabId: newTab.id,
      label: "\u26a1 " + title + " \u2192"
    });
  }

  S.renderTabBar();
  S.saveStateToDisk();
};

/** SA4E-445 — SOFT-close a tab on behalf of the EXTENSION (peer_close_tab).
 *  Keeps the tab's messages (archived) so a nav link can reopen it. */
S.closeTabFromHost = function (tabId) {
  if (!tabId) return;
  var tab = S.getTab(tabId);
  if (!tab || tab.archived) return;
  tab.archived = true; // soft close — history preserved for nav reopen
  if (S.activeTabId === tabId) {
    S.activeTabId = null;
    var next = S.firstVisibleTabId();
    if (next) S.switchToTab(next);
  }
  S.renderTabBar();
  S.saveStateToDisk();
};

  S.switchToTab = function (tabId) {
    if (!tabId) {
      console.warn('[switchToTab] No tabId provided');
      return;
    }
    var tab = S.getTab(tabId);
    if (!tab) {
      console.warn('[switchToTab] Tab not found: ' + tabId + ' — staying on current tab');
      // Optionally: show toast or postMessage chat:workingStatus with error
      if (S.vscode) {
        S.vscode.postMessage({ type: 'chat:workingStatus', payload: { working: false, label: 'Tab not found: ' + tabId } });
      }
      return;
    }
    if (tabId === S.activeTabId) return;
    // Save current tab state
    var current = S.getTab(S.activeTabId);
    if (current) {
      current.scrollPosition = messagesEl.scrollTop;
    }

    S.activeTabId = tabId;
    // SA4E-454 dot 8.1 Muc 3: master-detail — remember the last viewed child
    // of each root so clicking the root in the bar returns there.
    if (tab && tab.parentTabId) {
      S.lastViewedByRoot[tab.parentTabId] = tab.id;
    }
    // SA4E-454 dot 8.1 Muc 3: back bar is visible exactly while a subagent
    // tab is the active one (rail module renders it, loaded after this file).
    if (S.updateSubagentBackBar) S.updateSubagentBackBar(tab);
    if (S.renderJobsBanner) S.renderJobsBanner();
    // SA4E-369 AC4: focusing a tab acknowledges its peer activity — badge clears.
    if (tab && tab.peerUnread) {
      tab.peerUnread = 0;
      S.renderTabBar();
    }
    // SA4E-381 Issue 2: if the target tab is still streaming, ignore the saved
    // scroll position and jump to bottom (auto-follow resumes). Otherwise
    // clear the unread badge; streaming flag stays true until streamComplete.
    var wasStreaming = tab && tab.streaming;
    if (tab) {
      tab.unread = 0;
      if (!wasStreaming) tab.streaming = false;
    }

    // SA4E-391: flat replay — rebuild the whole transcript from tab.messages.
    // Live (streaming) entries are already IN tab.messages (appendBlock pushes
    // immediately), so replay shows the in-progress turn too; renderChatHistory
    // re-binds each entry's _el so further stream deltas keep updating in place.
    messagesEl.innerHTML = "";
    if (tab && tab.messages && tab.messages.length > 0) {
      S.hasMessages = false;
      S.renderChatHistory(tab.messages);
      if (!wasStreaming && tab.scrollPosition) {
        messagesEl.scrollTop = tab.scrollPosition;
      } else {
        S.scrollToBottom();
      }
    } else {
      // Empty tab — show welcome state
      messagesEl.classList.add("hidden");
      if (welcomeEl) welcomeEl.classList.remove("hidden");
      S.hasMessages = false;
    }

    if (tab) {
      // Update context icon for this tab
      S.updateContextIcon(tab.tokenCount, tab.maxTokens, tab.breakdown);
      // SA4E-454 1C: re-evaluate the Context Notice for the tab being shown
      // (its own maxTokens + modelId, not the previously viewed tab's).
      if (S.updateContextNotice) S.updateContextNotice(tab.maxTokens || 0, tab.id, tab.modelId || tab.model);
      S.lastThreshold = "safe"; // Reset to avoid false pulse
      if (S.updateSidebarTitle) S.updateSidebarTitle(tab.name, tab.id);
      // SA4E-411: a subagent tab is read-only (disable input + send).
      if (S.updateInputEnabled) S.updateInputEnabled(tab.id);
      if (S.updateSidebarContext) S.updateSidebarContext(tab.tokenCount || 0, tab.maxTokens || 0, tab.breakdown);
      // SA4E-391 per-tab model: restore THIS tab's model in the UI and drive
      // the single host engine config so the viewed tab's model is used.
      if (S.applyTabModel) S.applyTabModel(tab);
    }
    S.renderTabBar();
    // SA4E-454 dot 8: keep the active tab visible inside the scrollable bar.
    var activeTabEl = tabBar.querySelector('.tab-item[data-tab-id="' + tabId + '"]');
    if (activeTabEl && typeof activeTabEl.scrollIntoView === "function") {
      activeTabEl.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (S.refreshWorkingBar) S.refreshWorkingBar();
    if (S.refreshLoopState) S.refreshLoopState();
    vscode.postMessage({ type: "tab:switch", payload: { tabId: tabId } });
  };

  S.closeTab = function (tabId) {
    if (S.visibleTabCount() <= 1) return;
    var tab = S.getTab(tabId);
    if (!tab || tab.archived) return;
    tab.archived = true; // SOFT close — keep messages; reopenable via nav link
    // SA4E-454 dot 8.1 Muc 3: closing a ROOT tab archives its subagents too
    // (they stay reachable through the rail history / nav links).
    for (var i = 0; i < S.tabs.length; i++) {
      if (S.tabs[i].parentTabId === tabId) S.tabs[i].archived = true;
    }
    if (tabId === S.activeTabId) {
      S.activeTabId = null;
      var next = S.firstVisibleTabId();
      if (next) S.switchToTab(next);
    }
    S.renderTabBar();
    S.saveStateToDisk();
    vscode.postMessage({ type: "tab:close", payload: { tabId: tabId } });
  };

  S.renameTab = function (tabId, newName) {
    var tab = S.getTab(tabId);
    if (!tab) return;
    var trimmed = (newName || "").trim();
    if (!trimmed) return;
    tab.name = trimmed.substring(0, 30);
    S.renderTabBar();
    S.saveStateToDisk();
    vscode.postMessage({ type: "tab:rename", payload: { tabId: tabId, newName: tab.name } });
  };

  S.getTab = function (tabId) {
    for (var i = 0; i < S.tabs.length; i++) {
      if (S.tabs[i].id === tabId) return S.tabs[i];
    }
    return null;
  };

  /**
   * SA4E-445 — open a tab by id, restoring it from the soft-closed (archived)
   * state first if needed. Backs the parent<->child nav links so a link to a
   * closed subagent reopens it WITH its full message history. Returns false
   * when the tab does not exist at all.
   */
  S.openTab = function (tabId) {
    var tab = S.getTab(tabId);
    if (!tab) return false;
    if (tab.archived) {
      tab.archived = false;
      S.renderTabBar();
      S.saveStateToDisk();
    }
    S.switchToTab(tabId);
    return true;
  };

  // SA4E-445 UI: update ONE tab's running badge IN PLACE (no full tab-bar
  // rebuild). Called on high-frequency stream events so the tab bar stays
  // responsive — a full renderTabBar per event replaces the element mid-click
  // and swallows the click (the "header does not respond while a tab runs" bug).
  S.updateTabRunningBadge = function (tabId) {
    var tab = S.getTab(tabId);
    if (!tab) return;
    var el = tabBar.querySelector('.tab-item[data-tab-id="' + tabId + '"]');
    if (!el) return; // archived / not on the bar
    var badge = el.querySelector(".tab-status-badge.streaming");
    var running = tab.streaming || (S.tabRunning && S.tabRunning[tabId]);
    if (running && !badge) {
      badge = document.createElement("span");
      badge.className = "tab-status-badge streaming";
      badge.setAttribute("aria-hidden", "true");
      el.appendChild(badge);
    } else if (!running && badge) {
      badge.remove();
    }
  };

  S.renderTabBar = function () {
    // Remove all tab items (keep add button)
    var existingTabs = tabBar.querySelectorAll(".tab-item");
    for (var i = 0; i < existingTabs.length; i++) {
      existingTabs[i].remove();
    }

    // Create tab elements — SA4E-454 dot 8.1 Muc 3: ROOT tabs only
    // (subagent tabs render in the Left Subagent Rail, not here).
    for (var t = 0; t < S.tabs.length; t++) {
      var tab = S.tabs[t];
      if (!S.isRootTab(tab)) continue;
      var el = document.createElement("button");
      el.className = "tab-item" + (tab.id === S.activeTabId ? " active" : "");
      el.setAttribute("data-tab-id", tab.id);
      el.setAttribute("role", "tab");
      el.setAttribute("aria-selected", tab.id === S.activeTabId ? "true" : "false");
      // SA4E-381 Issue 2 AC7: badge info mirrored into aria-label.
      var labelParts = [tab.name];
      if (tab.streaming) labelParts.push("streaming in background");
      else if (tab.unread && tab.unread > 0) labelParts.push(tab.unread + " new messages");
      el.setAttribute("aria-label", labelParts.join(" — "));

      var label = document.createElement("span");
      label.className = "tab-label";
      label.textContent = tab.name;
      el.appendChild(label);

      // SA4E-381 Issue 2: composite tab status badge.
      // Priority 1: streaming dot (violet) > Priority 2: unread count pill > peer badge.
      if (tab.streaming || (S.tabRunning && S.tabRunning[tab.id])) {
        var statusBadge = document.createElement("span");
        statusBadge.className = "tab-status-badge streaming";
        statusBadge.setAttribute("aria-hidden", "true");
        el.appendChild(statusBadge);
      } else if (tab.unread && tab.unread > 0) {
        var countBadge = document.createElement("span");
        countBadge.className = "tab-status-badge unread";
        countBadge.textContent = tab.unread;
        countBadge.setAttribute("aria-label", tab.unread + " new messages");
        el.appendChild(countBadge);
      }

      // SA4E-369 AC4: unread peer-inbound badge (clears on tab focus).
      if (S.renderTabPeerBadge) S.renderTabPeerBadge(tab, el);

      if (S.visibleTabCount() > 1) {
        var closeBtn = document.createElement("span");
        closeBtn.className = "tab-close";
        closeBtn.setAttribute("aria-label", "Close tab");
        closeBtn.innerHTML = "\x26times;";
        closeBtn.setAttribute("data-tab-id", tab.id);
        el.appendChild(closeBtn);
      }

      tabBar.insertBefore(el, tabAddBtn);
    }

    // Update add button state
    tabAddBtn.disabled = S.visibleTabCount() >= S.MAX_TABS;
    tabAddBtn.title = S.visibleTabCount() >= S.MAX_TABS ? "Maximum " + S.MAX_TABS + " tabs" : "New conversation (Ctrl+Shift+T)";

    // SA4E-454 dot 8.1 Muc 3: the Left Subagent Rail re-renders with the bar.
    if (S.renderSubagentRail) S.renderSubagentRail();

    // Bind events
    S.bindTabEvents();
  };
})();
