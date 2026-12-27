/**
 * Chat Panel — Send + Working Status
 * sendMessage() pipeline (tab auto-rename, attachments, history tracking),
 * working bar state machine (setWorking/setGraphDone), statusLabel.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var inputEl = S.inputEl;
  var workingBar = S.workingBar;
  var workingText = S.workingText;
  var stopBtn = S.stopBtn;

  // KSA-240: prevents working re-activation after completion
  var graphDone = false;

  // === Send Message ===
  S.sendMessage = function () {
    // SA4E-411: a subagent tab is read-only — never send a chat message there.
    if (S.isSubagentTab) return;
    var text = S.getInputText().trim();
    if (!text && S.pastedAttachments.length === 0) return;
    // SA4E-454 1D-3: remember the last real prompt so the error Retry button
    // can resend it through this same send path.
    if (text) S.lastUserPrompt = text;

    // Reset graph completion flag for new interaction
    graphDone = false;

    S.showMessages();

    // KSA-240: Auto-rename tab to first message excerpt — BEFORE appending the
    // user block (the rename check reads messages.length === 0).
    var currentTab = S.getTab(S.activeTabId);
    var isFirst = currentTab && text && (!currentTab.messages || currentTab.messages.length === 0);
    if (isFirst) {
      var excerpt = text.substring(0, 25).trim();
      if (text.length > 25) excerpt += "\u2026";
      currentTab.name = excerpt;
      S.renderTabBar();
      vscode.postMessage({ type: "tab:rename", payload: { tabId: S.activeTabId, newName: excerpt } });
    }

    // SA4E-391: append the user block via the flat renderer (single source —
    // appendBlock pushes to tab.messages AND renders). The images ride ON the
    // user entry so the bubble shows thumbnails (not a "[Image: name]" string).
    var imageAtts = [];
    for (var a = 0; a < S.pastedAttachments.length; a++) {
      if (S.pastedAttachments[a].type === "image" && S.pastedAttachments[a].dataUrl) {
        imageAtts.push({ name: S.pastedAttachments[a].name, dataUrl: S.pastedAttachments[a].dataUrl });
      }
    }
    if (text || imageAtts.length > 0) {
      S.appendBlock(S.activeTabId, {
        role: "user",
        content: text,
        images: imageAtts.length > 0 ? imageAtts : undefined,
        timestamp: new Date().toISOString(),
      });
    }
    // SA4E-454: mark the tab RUNNING before setWorking — otherwise the next
    // refreshWorkingBar() (tab switch / any event) sees tabRunning=false and
    // HIDES #stop-btn + the Working bar while the turn is still planning.
    if (S.activeTabId) {
      S.tabRunning = S.tabRunning || {};
      S.tabRunning[S.activeTabId] = true;
      S.tabLabel = S.tabLabel || {};
      S.tabLabel[S.activeTabId] = "Planning…";
    }
    if (S.updateTabRunningBadge) S.updateTabRunningBadge(S.activeTabId);
    S.setWorking(true);

    var attachments = S.pastedAttachments.map(function (att) {
      return { name: att.name, type: att.type === "image" ? "image/png" : "application/octet-stream", size: 0, uri: att.dataUrl || "" };
    });

    vscode.postMessage({
      type: "chat:userMessage",
      // SA4E-391 Issue 2 (stream routing): carry the REAL active tab id so the
      // host can stamp it as originTabId on every stream/tool event of this
      // turn. Without it the host used a placeholder ("default") that matched
      // no tab UUID, so routeStreamEvent dropped every chunk.
      tabId: S.activeTabId,
      text: text || "(attached files)",
      context: S.contextItems.length > 0 ? S.contextItems : undefined,
      attachments: attachments.length > 0 ? attachments : undefined
    });

    inputEl.innerHTML = "";
    inputEl.style.height = "auto";
    S.clearContextChips();
    // Save to history for Up/Down navigation. SA4E-391: store an ENTRY that
    // carries the attached images too (previously only text was kept, so a
    // recalled message lost its image). Read `imageAtts` BEFORE we clear
    // pastedAttachments below.
    if (text || (imageAtts && imageAtts.length)) {
      S.messageHistory.push({ text: text || "", images: (imageAtts && imageAtts.length) ? imageAtts.slice() : undefined });
      if (S.messageHistory.length > 50) S.messageHistory.shift();
    }
    S.pastedAttachments = [];
    S.renderAttachments();
    S.historyIndex = -1;
    S.pendingInput = "";
  };

  // === Working Status ===
  S.setWorking = function (active, label) {
    if (active) {
      // Don't re-activate if graph already signaled final completion
      if (graphDone) return;
      workingBar.classList.add("active");
      workingText.textContent = label || "Working...";
      stopBtn.style.display = "inline-flex";
      S.isStreaming = true;
    // SA4E-381 Issue 3: reset turn-level counters
    S.turnStartTime = Date.now();
    S.turnThinkCount = 0;
    } else {
      workingBar.classList.remove("active");
      stopBtn.style.display = "none";
      S.isStreaming = false;
      // Fix J: no working bar = no approval prompt (timeout/auto-reject cleans up too).
      S.hideApprovalButtons();
    }
    if (S.updateComposerMode) S.updateComposerMode();
  };

  // Called only by chat:workingStatus message — marks graph as truly done
  S.setGraphDone = function () {
    graphDone = true;
    // SA4E-454: the turn ended — clear the running mark so refreshWorkingBar()
    // does NOT resurrect a stale #stop-btn on the next event.
    if (S.activeTabId && S.tabRunning) {
      S.tabRunning[S.activeTabId] = false;
      if (S.updateTabRunningBadge) S.updateTabRunningBadge(S.activeTabId);
    }
    S.setWorking(false);
    if (S.updateComposerMode) S.updateComposerMode();
  };

  // SA4E-445 UI: the working bar reflects ONLY the viewed tab. Background tabs
  // that are running show a per-tab badge instead (no shared ambiguous line).
  S.refreshWorkingBar = function () {
    var id = S.activeTabId;
    var t = S.getTab ? S.getTab(id) : null;
    // SA4E-411: a subagent tab is read-only (no chat input) — the Stop button
    // stays available to cancel the running worker.
    if (S.updateInputEnabled) S.updateInputEnabled(id);
    var running = (S.tabRunning && S.tabRunning[id]) || (t && t.streaming);
    if (running) {
      var name = t && (t.title || t.name) ? (t.title || t.name) : "";
      var label = (S.tabLabel && S.tabLabel[id]) || "Working...";
      S.workingTabId = id;
      S.setWorking(true, name ? name + " — " + label : label);
    } else {
      S.workingTabId = null;
      S.setWorking(false);
    }
    if (S.updateComposerMode) S.updateComposerMode();
  };

  // Map a node status signal to a friendly working-bar label.
  S.statusLabel = function (nodeId, status) {
    var node = (nodeId || "agent").toString();
    var s = (status || "").toString();
    if (s === "active" || s === "") {
      return node === "chat" ? "Thinking..." : node.toUpperCase() + " working...";
    }
    return node.toUpperCase() + ": " + s;
  };
})();
