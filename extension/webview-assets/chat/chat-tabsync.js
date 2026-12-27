/**
 * Chat Panel — Tab/Context Sync + Persistence (KSA-240)
 * tab:updated (full model restore), tab:contextUpdate (token gauge),
 * debounced saveStateToDisk.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;

  // === Tab/Context Update Handlers (KSA-240) ===
  S.handleTabsUpdated = function (payload) {
    if (!payload) return;
    if (payload.tabs) {
      S.tabs = payload.tabs.map(function(t) {
        // SA4E-381 Issue 2: restore unread; stale streaming:true (no live
        // stream after webview reload) always resets to false — a new
        // chat:streamChunk will set it again if the turn is still alive.
        // SA4E-408: preserve context breakdown across tab state replacement.
        return {
          id: t.id, name: t.name, messages: t.messages || [],
          tokenCount: t.tokenCount || 0, maxTokens: t.maxTokens || 128000,
          streaming: false,
          unread: t.unread || 0,
          peerUnread: t.peerUnread || 0,
          breakdown: t.breakdown,
          modelId: t.modelId,
          engineRunId: t.engineRunId || t.runId,
          parentTabId: t.parentTabId,
          archived: t.archived,
          // SA4E-454 dot 8.1 Muc 3: subagent-rail fields survive a reload.
          role: t.role, round: t.round, isVerifier: t.isVerifier,
          subagentStatus: t.subagentStatus, toolCount: t.toolCount,
          // SA4E-454 UI Polish: the run (chat-turn) grouping + scope survive too.
          runKey: t.runKey, runTimestamp: t.runTimestamp, runPrompt: t.runPrompt,
          runPromptFull: t.runPromptFull, scopeLabel: t.scopeLabel,
          scopeFull: t.scopeFull, createdAt: t.createdAt,
        };
      });
    }
    // Restore input history if provided
    if (payload.messageHistory && Array.isArray(payload.messageHistory)) {
      S.messageHistory = payload.messageHistory;
    } else {
      // Fallback: rebuild history from user messages in all tabs. SA4E-391:
      // keep the attached images on the recalled entry so Up/Down restores
      // the picture too (entry = { text, images }).
      S.messageHistory = [];
      for (var ti = 0; ti < S.tabs.length; ti++) {
        var tabMsgs = S.tabs[ti].messages || [];
        for (var mi = 0; mi < tabMsgs.length; mi++) {
          var um = tabMsgs[mi];
          if (um.role === "user" && (um.content || (um.images && um.images.length))) {
            S.messageHistory.push({ text: um.content || "", images: (um.images && um.images.length) ? um.images : undefined });
          }
        }
      }
      if (S.messageHistory.length > 50) S.messageHistory = S.messageHistory.slice(-50);
    }
    // Update tabCounter to avoid duplicate names
    S.tabCounter = S.tabs.length;

    // Render tab bar first, then switch to active tab to render its messages correctly
    if (payload.activeTabId && S.getTab(payload.activeTabId) && !S.getTab(payload.activeTabId).archived) {
      // Force activeTabId to differ so switchToTab actually executes
      S.activeTabId = "";
      S.renderTabBar();
      S.switchToTab(payload.activeTabId);
    } else if (S.tabs.length > 0) {
      S.activeTabId = "";
      S.renderTabBar();
      var firstVisible = S.firstVisibleTabId();
      if (firstVisible) S.switchToTab(firstVisible);
      else S.renderTabBar();
    } else {
      S.renderTabBar();
    }
  };

  S.handleContextUpdate = function (payload) {
    if (!payload) return;
    // Update local tab data
    var targetTabId = payload.tabId || S.activeTabId;
    var tab = S.getTab(targetTabId);
    if (!tab) tab = S.getTab(S.activeTabId);
    // SA4E-454 dot 8.5 Muc 7: remember the REAL window — new tabs inherit it
    // instead of the bogus default `0 / 128K` (S.currentMaxTokens was never set).
    if (payload.maxTokens > 0) S.currentMaxTokens = payload.maxTokens;
    if (tab) {
      tab.tokenCount = payload.tokenCount;
      tab.maxTokens = payload.maxTokens;
      // dot 8.5 Muc 7: the server truth SNAPS the live stream estimate away.
      tab._baseTokenCount = undefined;
      tab._liveStreamChars = 0;
      // SA4E-454 m3 Bug #5: the REALTIME live-usage payload has no breakdown —
      // keep the last known breakdown instead of wiping it with undefined.
      if (payload.breakdown) tab.breakdown = payload.breakdown;
      // SA4E-454 UI fix: the REAL per-category token counts (subagent tabs get
      // these enriched by recordLiveContextUpdate) — keeps MCP/Steering honest.
      if (payload.breakdownTokens) tab.breakdownTokens = payload.breakdownTokens;
      // SA4E-454 1C: remember the model that produced this window so the
      // Context Notice can be dismissed per (tabId, modelId).
      if (payload.modelId) tab.modelId = payload.modelId;
    }
    // SA4E-454 dot 8.1 Muc 2: effective breakdown for a LIVE payload (no
    // breakdown field) — derive conversation = pct - mcpTools - steering from
    // the last known split so the numbers never freeze or reset to a bogus
    // all-conversation value after a tab:switch.
    var effBreakdown = payload.breakdown || (tab ? tab.breakdown : null) || null;
    if (!payload.breakdown && tab && tab.breakdown && payload.maxTokens > 0) {
      var livePct = Math.min(100, Math.round((payload.tokenCount / payload.maxTokens) * 100));
      effBreakdown = {
        conversation: Math.max(0, livePct - (tab.breakdown.mcpTools || 0) - (tab.breakdown.steering || 0)),
        mcpTools: tab.breakdown.mcpTools || 0,
        steering: tab.breakdown.steering || 0
      };
    }
    // SA4E-454 UI fix: the token-count twin of effBreakdown — for a LIVE payload
    // without breakdownTokens, keep the tab's real MCP/Steering tokens and let
    // conversation absorb the rest (so a subagent never shows "MCP tools: 0%").
    var effBreakdownTokens = payload.breakdownTokens || (tab ? tab.breakdownTokens : null) || null;
    if (!payload.breakdownTokens && tab && tab.breakdownTokens && payload.tokenCount > 0) {
      effBreakdownTokens = {
        conversation: Math.max(0, payload.tokenCount - (tab.breakdownTokens.mcpTools || 0) - (tab.breakdownTokens.steering || 0)),
        mcpTools: tab.breakdownTokens.mcpTools || 0,
        steering: tab.breakdownTokens.steering || 0
      };
    }
    // SA4E-454 dot 8.1 Muc 2/3: the subagent rail tracks EVERY tab's usage —
    // also background worker tabs (their icon must never hit the header,
    // but the rail item meta updates in place).
    if (S.updateSubagentRailItem) S.updateSubagentRailItem(targetTabId);
    // SA4E-445 FIX: the gauge + the sidebar show the VIEWED tab only. A
    // BACKGROUND worker tab reports its own usage (peer:context) — its
    // numbers must never overwrite the icon of the tab the user reads.
    var isActive = !targetTabId || targetTabId === S.activeTabId;
    if (!isActive) return;
    S.updateContextIcon(payload.tokenCount, payload.maxTokens, effBreakdown, effBreakdownTokens);
    // SA4E-454 1C: drive the UX Context Notice with the REAL maxTokens +
    // the tab/model pair (banner above the input area).
    if (S.updateContextNotice) {
      S.updateContextNotice(payload.maxTokens, targetTabId, payload.modelId || (tab && (tab.modelId || tab.model)));
    }
    // SA4E-391: mirror into the OpenCode sidebar Context section — with the
    // tab's (kept) breakdown, not the live payload's undefined.
    if (S.updateSidebarContext) S.updateSidebarContext(payload.tokenCount, payload.maxTokens, tab ? tab.breakdown : payload.breakdown);
  };

  // === State Persistence (KSA-240) ===
  var saveTimer = null;

  /**
   * SA4E-391: produce a CLEAN, structured-clone-safe copy of the tabs for
   * persistence. The flat renderer stamps a live DOM node on each entry
   * (`entry._el`); postMessage structured-clone throws DataCloneError on DOM
   * nodes, which can silently drop the save (losing attached images on
   * reload). Strip `_el` and keep only the serializable fields — including
   * `images` so a recalled/restored message keeps its picture.
   */
  function sanitizeTabsForSave(tabs) {
    return (tabs || []).map(function (t) {
      var msgs = (t.messages || []).map(function (m) {
        var out = {
          role: m.role,
          content: m.content,
          text: m.text,
          nodeId: m.nodeId,
          durationMs: m.durationMs,
          toolCount: m.toolCount,
          timestamp: m.timestamp,
          peerTaskId: m.peerTaskId,
          retryable: m.retryable,
        };
        // SA4E-445: keep parent<->child nav-link fields so links survive reload.
        if (m.role === "agent-link") {
          out.agentTabId = m.agentTabId;
          out.direction = m.direction;
          out.label = m.label;
        }
        // SA4E-445: keep the sub-agent activity fields so the live summary
        // below the spawn tool call survives a reload.
        if (m.role === "peer-activity") {
          out.anchorToolId = m.anchorToolId;
          out.spawnToolCallId = m.spawnToolCallId;
          out.agents = m.agents;
          out.total = m.total;
        }
        // SA4E-445: keep workerTabId for peer-reply-hydrated so the "→ Mở tab con"
        // button on the hydrated reply card survives a reload.
        if (m.role === "peer-reply-hydrated" && m.workerTabId) {
          out.workerTabId = m.workerTabId;
        }
        if (m.images && m.images.length) {
          out.images = m.images.map(function (im) { return { name: im.name, dataUrl: im.dataUrl || im.uri }; });
        }
        if (m.toolData) {
          out.toolData = {
            id: m.toolData.id, name: m.toolData.name, args: m.toolData.args,
            status: m.toolData.status, result: m.toolData.result,
            error: m.toolData.error, duration: m.toolData.duration, timestamp: m.toolData.timestamp,
          };
        }
        return out;
      });
      return {
        id: t.id, name: t.name, messages: msgs,
        tokenCount: t.tokenCount, maxTokens: t.maxTokens,
        model: t.model, modelId: t.modelId, scrollPosition: t.scrollPosition,
        peerUnread: t.peerUnread, breakdown: t.breakdown,
        engineRunId: t.engineRunId, parentTabId: t.parentTabId, archived: t.archived,
        // SA4E-454 dot 8.1 Muc 3: subagent-rail fields persist across reloads.
        role: t.role, round: t.round, isVerifier: t.isVerifier,
        subagentStatus: t.subagentStatus, toolCount: t.toolCount,
        // SA4E-454 UI Polish: the run (chat-turn) grouping + scope persist too.
        runKey: t.runKey, runTimestamp: t.runTimestamp, runPrompt: t.runPrompt,
        runPromptFull: t.runPromptFull, scopeLabel: t.scopeLabel,
        scopeFull: t.scopeFull, createdAt: t.createdAt,
        // SA4E-454 1D-3: keep the retryable flag so a persisted error block
        // still renders its Retry button after a webview reload.
      };
    });
  }

  /** History entries may carry base64 images — copy only serializable fields. */
  function sanitizeHistoryForSave(history) {
    return (history || []).map(function (h) {
      if (h && typeof h === "object") {
        return { text: h.text || "", images: (h.images && h.images.length) ? h.images.map(function (im) { return { name: im.name, dataUrl: im.dataUrl || im.uri }; }) : undefined };
      }
      return h; // legacy plain-string entry
    });
  }

  S.saveStateToDisk = function () {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function() {
      vscode.postMessage({
        type: "chat:saveState",
        payload: {
          tabs: sanitizeTabsForSave(S.tabs),
          activeTabId: S.activeTabId,
          messageHistory: sanitizeHistoryForSave(S.messageHistory),
        }
      });
    }, 500);
  };
})();
