/**
 * Chat Panel — Per-Tab Stream Routing (SA4E-391 flat renderer)
 * Single choke point S.routeStreamEvent(msg): every tab-scoped stream event
 * (streamChunk / streamComplete / toolCall / toolCallUpdate) is dispatched to
 * the flat renderer, which always updates the OWNING tab's model and renders
 * DOM only while that tab is active. Background turns bump the unread pill.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  // SA4E-454 dot 8.5 Muc 7 — the LIVE STREAM estimate: streamed chars on top of
  // the turn's base count, snapped back to the server truth on the next
  // tab:contextUpdate / streamComplete. Best-effort: a gauge failure must
  // NEVER break the stream routing.
  function estimateLiveStreamTokens(tab, delta) {
    try {
      if (tab._baseTokenCount === undefined) tab._baseTokenCount = tab.tokenCount || 0;
      tab._liveStreamChars = (tab._liveStreamChars || 0) + delta;
      var now = Date.now();
      if (now - (tab._lastLiveGauge || 0) < 400) return;
      tab._lastLiveGauge = now;
      tab.tokenCount = (tab._baseTokenCount || 0) + Math.ceil(tab._liveStreamChars / 4);
      if (tab.parentTabId && S.updateSubagentRailItem) S.updateSubagentRailItem(tab.id);
      if (tab.id === S.activeTabId && S.updateContextIcon && tab.maxTokens > 0) {
        S.updateContextIcon(tab.tokenCount, tab.maxTokens);
      }
    } catch (e) { /* gauge-only — never break the stream */ }
  }

  function resetLiveStreamEstimate(tab) {
    tab._baseTokenCount = undefined;
    tab._liveStreamChars = 0;
  }

  S.routeStreamEvent = function (msg) {
    var targetTabId = S.getMessageTargetTabId(msg);
    var tab = S.getTab(targetTabId);
    if (!tab) return;
    var isActive = targetTabId === S.activeTabId;

    switch (msg.type) {
      case "chat:streamChunk":
        tab.streaming = true; // per-tab streaming flag (drives the working bar on switch)
        // SA4E-454 dot 8.5 Muc 7: the context gauge used to FREEZE while the
        // model streamed "Thinking..." for minutes — estimate ~1 token / 4
        // streamed chars (throttled) on top of the turn's base count.
        estimateLiveStreamTokens(tab, typeof msg.content === "string" ? msg.content.length : 0);
        S.handleStreamChunk(msg, targetTabId);
        break;
      case "chat:streamComplete":
        S.handleStreamComplete(msg, targetTabId);
        tab.streaming = false;
        resetLiveStreamEstimate(tab);
        if (!isActive) { tab.unread = (tab.unread || 0) + 1; }
        break;
      case "chat:toolCall":
        tab.streaming = true;
        // SA4E-391 Bug 2: a tool call is a chronological boundary — close the
        // live thinking/answer blocks BEFORE the tool block is appended, so the
        // post-tool text opens a NEW block AFTER the tool instead of merging
        // into the pre-tool answer (which pushed the tool block to the end).
        if (S.flushLiveBlocks) S.flushLiveBlocks(targetTabId);
        // Count the tool against the live turn so turn-meta can show "N tools".
        // SA4E-454 dot 8.4.1 Muc 7: tab.toolCount is the SSOT — a background
        // worker whose tab.live does not exist YET still counts (the rail used
        // to show "· 0 tools" for all 8/8 workers until they became active).
        tab.toolCount = (tab.toolCount || 0) + 1;
        if (tab.live) tab.live.toolCount = (tab.live.toolCount || 0) + 1;
        S.renderToolCall(msg.toolCall, false, msg.requiresApproval, targetTabId);
        break;
      case "chat:toolCallUpdate":
        S.updateToolCall(msg, targetTabId);
        break;
    }

    // SA4E-454 dot 8.1 Muc 3: stream/tool events mark a subagent tab running
    // (+ live tool count) and refresh ONLY its rail item in place.
    if (tab.parentTabId) {
      if (msg.type === "chat:streamChunk" || msg.type === "chat:toolCall" || msg.type === "chat:toolCallUpdate") {
        tab.subagentStatus = "running";
        // dot 8.4.1 Muc 7: never SHRINK the cumulative count to the per-turn live count.
        tab.toolCount = Math.max(tab.toolCount || 0, tab.live ? (tab.live.toolCount || 0) : 0);
      }
      if (S.updateSubagentRailItem) S.updateSubagentRailItem(targetTabId);
    }

    if (!isActive) {
      // SA4E-445 UI: update only THIS tab's badge in place — never rebuild the
      // whole tab bar per stream event (that swallowed clicks on the header).
      if (S.updateTabRunningBadge) S.updateTabRunningBadge(targetTabId);
      else if (S.renderTabBar) S.renderTabBar();
      S.saveStateToDisk(); // already debounced (500ms) inside saveStateToDisk
    }
  };
})();
