/**
 * Chat Panel — Input Helpers & Bindings
 * Contenteditable input read/write, slash badges, welcome suggestions,
 * send button + Enter/Arrow history keybindings, auto-resize.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var inputEl = S.inputEl;
  var sendBtn = S.sendBtn;
  var welcomeEl = S.welcomeEl;

  // === History recall (SA4E-391: text + attached images) ===
  // A history entry is either a legacy plain string (text only) or
  // { text, images:[{name,dataUrl}] }. These helpers read both shapes.
  function historyText(entry) {
    return (entry && typeof entry === "object") ? (entry.text || "") : (entry || "");
  }
  /** Replace the pasted-attachment list with the recalled entry's images. */
  function restoreHistoryImages(entry) {
    var imgs = (entry && typeof entry === "object" && entry.images) ? entry.images : [];
    S.pastedAttachments = imgs.map(function (im) {
      return { type: "image", name: im.name, dataUrl: im.dataUrl };
    });
    if (S.renderAttachments) S.renderAttachments();
  }
  /** Recall a history entry: restore its text AND its attached images. */
  function recallHistory(entry) {
    S.setInputText(historyText(entry));
    restoreHistoryImages(entry);
  }

  // === Contenteditable Input Helpers ===
  S.getInputText = function () {
    var clone = inputEl.cloneNode(true);
    var badges = clone.querySelectorAll(".slash-badge");
    for (var i = 0; i < badges.length; i++) {
      var textNode = document.createTextNode(badges[i].getAttribute("data-value") + " ");
      badges[i].parentNode.replaceChild(textNode, badges[i]);
    }
    return (clone.innerText || clone.textContent || "").replace(/\n$/, "");
  };

  S.setInputText = function (text) {
    inputEl.textContent = text;
  };

  S.clearInput = function () {
    inputEl.innerHTML = "";
  };

  S.isInputEmpty = function () {
    return !inputEl.textContent.trim() && !inputEl.querySelector(".slash-badge");
  };

  /**
   * SA4E-411: a SUBAGENT tab (parentTabId set) is a worker — the user cannot
   * type a chat message there. Disable the input + send button; the Stop button
   * stays available (it cancels the running worker task).
   */
  S.updateInputEnabled = function (tabId) {
    var t = S.getTab ? S.getTab(tabId) : null;
    var isSubagent = !!(t && t.parentTabId);
    S.isSubagentTab = isSubagent;
    if (inputEl) {
      inputEl.contentEditable = isSubagent ? "false" : "true";
      inputEl.setAttribute("aria-disabled", isSubagent ? "true" : "false");
      inputEl.setAttribute("data-placeholder", isSubagent ? "Subagent tab — read-only (use Stop to cancel)" : "");
    }
    if (sendBtn) sendBtn.disabled = isSubagent;
    if (S.updateComposerMode) S.updateComposerMode();
  };

  /** SA4E-482: toggle Send (idle) vs Steer + Queue (running) on normal tabs. */
  S.updateComposerMode = function () {
    var running = !!(S.activeTabId && S.tabRunning && S.tabRunning[S.activeTabId]);
    var showSplit = running && !S.isSubagentTab;
    var steerBtn = document.getElementById("steer-btn");
    var queueBtn = document.getElementById("queue-btn");
    if (sendBtn) sendBtn.classList.toggle("hidden", showSplit);
    if (steerBtn) { steerBtn.classList.toggle("hidden", !showSplit); steerBtn.disabled = !showSplit; }
    if (queueBtn) { queueBtn.classList.toggle("hidden", !showSplit); queueBtn.disabled = !showSplit; }
    if (inputEl && !S.isSubagentTab) {
      inputEl.setAttribute("aria-placeholder", running
        ? "Type to queue (Enter) or steer current turn (Ctrl+Enter)..."
        : "Ask a question or describe a task...");
    }
    if (S.renderQueuePanel) S.renderQueuePanel(S.activeTabId);
  };

  S.insertSlashBadge = function (label, value, icon) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return;
    var range = sel.getRangeAt(0);
    var textNode = range.startContainer;
    if (textNode.nodeType === 3) {
      var text = textNode.textContent;
      var offset = range.startOffset;
      var before = text.substring(0, offset);
      var slashIdx = before.lastIndexOf("/");
      if (slashIdx !== -1) {
        textNode.textContent = text.substring(0, slashIdx) + text.substring(offset);
        var badge = document.createElement("span");
        badge.className = "slash-badge";
        badge.contentEditable = "false";
        badge.setAttribute("data-value", value);
        badge.innerHTML = '<span class="badge-icon">' + icon + '</span> /' + S.escapeHtml(label);
        var afterText = textNode.splitText(slashIdx);
        textNode.parentNode.insertBefore(badge, afterText);
        var space = document.createTextNode("\u00A0");
        badge.parentNode.insertBefore(space, badge.nextSibling);
        var newRange = document.createRange();
        newRange.setStartAfter(space);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    }
  };

  S.getCursorContext = function () {
    var sel = window.getSelection();
    if (!sel.rangeCount) return { text: "", cursorPos: 0 };
    var range = sel.getRangeAt(0);
    var node = range.startContainer;
    if (node.nodeType === 3) {
      return { text: node.textContent, cursorPos: range.startOffset, textNode: node };
    }
    return { text: "", cursorPos: 0 };
  };

  // === Welcome Suggestions ===
  var suggestionBtns = welcomeEl.querySelectorAll(".welcome-suggestions button");
  for (var i = 0; i < suggestionBtns.length; i++) {
    suggestionBtns[i].addEventListener("click", function () {
      var action = this.getAttribute("data-action");
      if (action) {
        vscode.postMessage({ type: "executeCommand", command: "kiroSdlc." + action });
        return;
      }
      var cmd = this.getAttribute("data-cmd");
      S.setInputText(cmd);
      inputEl.focus();
      if (cmd === "status" || cmd === "resume") {
        S.sendMessage();
      }
    });
  }

  // === Send ===
  // Lazy lookup: chat-input.js loads BEFORE chat-send.js defines S.sendMessage,
  // so binding the reference directly would attach `undefined` (dead button).
  // The wrapper resolves S.sendMessage at click time, matching the Enter path.
  sendBtn.addEventListener("click", function () { S.sendMessage(); });
  var steerBtnEl = document.getElementById("steer-btn");
  var queueBtnEl = document.getElementById("queue-btn");
  if (steerBtnEl) steerBtnEl.addEventListener("click", function () { if (S.sendSteerMessage) S.sendSteerMessage(); });
  if (queueBtnEl) queueBtnEl.addEventListener("click", function () { if (S.queueAdd) S.queueAdd(); });

  inputEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      var isRunning = !!(S.activeTabId && S.tabRunning && S.tabRunning[S.activeTabId]);
      if (isRunning && !S.isSubagentTab) {
        if ((e.ctrlKey || e.metaKey || e.altKey) && S.sendSteerMessage) S.sendSteerMessage();
        else if (S.queueAdd) S.queueAdd();
        return;
      }
      S.sendMessage();
    }
    if (e.key === "#" && S.isInputEmpty()) {
      e.preventDefault();
      S.toggleContextMenu();
    }
    // Up/Down arrow history navigation.
    // ArrowUp opens history when the input is empty; once navigating
    // (historyIndex !== -1) the input holds a recalled command (not empty),
    // so keep responding to ArrowUp to walk further back — gating on
    // isInputEmpty() alone would stop after the first recall.
    if (e.key === "ArrowUp" && (S.isInputEmpty() || S.historyIndex !== -1) && S.messageHistory.length > 0) {
      e.preventDefault();
      if (S.historyIndex === -1) {
        S.pendingInput = S.getInputText();
        S.historyIndex = S.messageHistory.length - 1;
      } else if (S.historyIndex > 0) {
        S.historyIndex--;
      }
      recallHistory(S.messageHistory[S.historyIndex]);
      inputEl.style.height = "auto";
      inputEl.style.height = Math.min(inputEl.scrollHeight, 300) + "px";
    }
    if (e.key === "ArrowDown" && S.historyIndex !== -1) {
      e.preventDefault();
      if (S.historyIndex < S.messageHistory.length - 1) {
        S.historyIndex++;
        recallHistory(S.messageHistory[S.historyIndex]);
      } else {
        S.historyIndex = -1;
        S.setInputText(S.pendingInput);
        restoreHistoryImages(undefined); // leaving history → drop recalled images
      }
      inputEl.style.height = "auto";
      inputEl.style.height = Math.min(inputEl.scrollHeight, 300) + "px";
    }
  });

  inputEl.addEventListener("input", function () {
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(inputEl.scrollHeight, 300) + "px";
  });
})();
