/**
 * SA4E-482 — Per-tab FIFO Message Queue Panel UI.
 * SEC-08: ZERO innerHTML usage — all dynamic strings rendered via textContent / DOM APIs.
 */
(function () {
  "use strict";
  var S = window.ChatState;
  S.tabQueues = S.tabQueues || {};
  var editingItemId = null, collapsed = false, clearConfirmTimer = null, clearArmed = false;

  function makeBtn(cls, label, ariaLabel, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = cls;
    btn.textContent = label;
    btn.title = ariaLabel;
    btn.setAttribute("aria-label", ariaLabel);
    btn.addEventListener("click", onClick);
    return btn;
  }

  function mapComposerAttachments() {
    return (S.pastedAttachments || []).map(function (att) {
      var mime = att.mimeType || (att.type === "image" ? "image/png" : "application/octet-stream");
      return { name: att.name || "attachment", type: mime, size: Number(att.size) || 0, uri: att.dataUrl || att.uri || "" };
    });
  }

  function pauseCopy(reason) {
    return reason === "error"
      ? "Queue paused — previous turn failed. Review items before resuming."
      : "Queue paused — turn was stopped. Pending items will not auto-run.";
  }

  function renderHeader(snap) {
    var countEl = document.getElementById("queue-count");
    var pill = document.getElementById("queue-status-pill");
    var resumeBtn = document.getElementById("queue-resume-btn");
    var banner = document.getElementById("queue-paused-banner");
    var notice = document.getElementById("queue-inline-notice");
    var toggle = document.getElementById("queue-toggle");
    var chev = document.getElementById("queue-chevron");
    var paused = snap.status === "paused";
    if (countEl) countEl.textContent = "Queue (" + snap.items.length + ")";
    if (pill) {
      pill.textContent = paused ? "Paused" : "Waiting";
      pill.className = "queue-status-pill " + (paused ? "queue-status-paused" : "queue-status-active");
    }
    if (resumeBtn) resumeBtn.classList.toggle("hidden", !paused);
    if (banner) { banner.textContent = paused ? pauseCopy(snap.pauseReason) : ""; banner.classList.toggle("hidden", !paused); }
    if (notice) { notice.textContent = snap.errorMessage || ""; notice.classList.toggle("hidden", !snap.errorMessage); }
    if (toggle) toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    if (chev) chev.textContent = collapsed ? "\u25B8" : "\u25BE";
  }

  function buildMeta(item) {
    var meta = document.createElement("span");
    meta.className = "queue-meta";
    if (item.attachments && item.attachments.length > 0) {
      var attPill = document.createElement("span");
      attPill.className = "queue-meta-pill";
      attPill.textContent = "\uD83D\uDCCE " + item.attachments.length;
      attPill.setAttribute("aria-label", item.attachments.length + " attachment" + (item.attachments.length === 1 ? "" : "s"));
      meta.appendChild(attPill);
    }
    if (item.source === "steer_fallback") {
      var src = document.createElement("span");
      src.className = "queue-meta-pill";
      src.textContent = "From steer";
      meta.appendChild(src);
    }
    return meta;
  }

  function buildEditRow(row, item, idx, tabId) {
    row.classList.add("editing");
    var ta = document.createElement("textarea");
    ta.className = "queue-edit-input";
    ta.rows = 2;
    ta.value = item.text || "";
    ta.setAttribute("aria-label", "Edit queued message #" + (idx + 1));
    var actions = document.createElement("div");
    actions.className = "queue-actions";
    function save() {
      var nextText = ta.value.trim();
      if (!nextText && !(item.attachments && item.attachments.length > 0)) return;
      editingItemId = null;
      // Omit attachments/context so host preserves them during text-only edit.
      S.vscode.postMessage({ type: "chat:queueUpdate", tabId: tabId, itemId: item.id, text: nextText });
    }
    function cancel() { editingItemId = null; S.renderQueuePanel(tabId); }
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); }
      if (e.key === "Escape") { e.preventDefault(); cancel(); }
    });
    actions.appendChild(makeBtn("queue-action-btn queue-save-btn", "Save", "Save edited item", save));
    actions.appendChild(makeBtn("queue-action-btn", "Cancel", "Cancel editing", cancel));
    row.appendChild(ta); row.appendChild(buildMeta(item)); row.appendChild(actions);
  }

  function buildViewRow(row, item, idx, tabId) {
    var num = document.createElement("span");
    num.className = "queue-idx"; num.textContent = "#" + (idx + 1);
    var summary = document.createElement("span");
    summary.className = "queue-summary";
    summary.textContent = item.text || "(attached files)";
    summary.title = item.text || "";
    summary.addEventListener("click", function () { summary.classList.toggle("expanded"); });
    var actions = document.createElement("div");
    actions.className = "queue-actions";
    actions.appendChild(makeBtn("queue-action-btn", "Edit", "Edit queued item #" + (idx + 1), function () { editingItemId = item.id; S.renderQueuePanel(tabId); }));
    if (idx > 0) {
      actions.appendChild(makeBtn("queue-action-btn", "\u2191", "Move item #" + (idx + 1) + " up", function () {
        S.vscode.postMessage({ type: "chat:queueReorder", tabId: tabId, itemId: item.id, toIndex: idx - 1 });
      }));
      var nextBtn = makeBtn("queue-action-btn", "Send Next", "Move item #" + (idx + 1) + " to front of queue", function () {
        nextBtn.disabled = true; S.vscode.postMessage({ type: "chat:queueSendNext", tabId: tabId, itemId: item.id });
      });
      actions.appendChild(nextBtn);
    }
    var delBtn = makeBtn("queue-action-btn queue-action-btn-danger", "Delete", "Delete queued item #" + (idx + 1), function () {
      delBtn.disabled = true; S.vscode.postMessage({ type: "chat:queueRemove", tabId: tabId, itemId: item.id });
    });
    actions.appendChild(delBtn);
    row.appendChild(num); row.appendChild(summary); row.appendChild(buildMeta(item)); row.appendChild(actions);
  }

  S.renderQueuePanel = function (tabId) {
    var panel = document.getElementById("queue-panel");
    var listEl = document.getElementById("queue-list");
    if (!panel || !listEl) return;
    var snap = (tabId && S.tabQueues[tabId]) || { status: "active", items: [] };
    if (S.isSubagentTab || !snap.items || snap.items.length === 0) {
      panel.classList.add("hidden"); listEl.textContent = ""; return;
    }
    panel.classList.remove("hidden");
    renderHeader(snap);
    listEl.classList.toggle("hidden", collapsed);
    listEl.textContent = "";
    for (var i = 0; i < snap.items.length; i++) {
      var item = snap.items[i], row = document.createElement("div");
      row.className = "queue-item"; row.setAttribute("role", "listitem");
      if (editingItemId === item.id) buildEditRow(row, item, i, tabId);
      else buildViewRow(row, item, i, tabId);
      listEl.appendChild(row);
    }
  };

  S.queueAdd = function () {
    if (S.isSubagentTab || !S.activeTabId) return;
    var text = S.getInputText ? S.getInputText().trim() : "";
    var attachments = mapComposerAttachments();
    if (!text && attachments.length === 0) return;
    var context = S.contextItems && S.contextItems.length > 0 ? S.contextItems.slice() : undefined;
    S.lastPendingQueueDraft = text;
    S.vscode.postMessage({ type: "chat:queueAdd", tabId: S.activeTabId, text: text, context: context, attachments: attachments.length > 0 ? attachments : undefined });
    if (S.inputEl) { S.inputEl.textContent = ""; S.inputEl.style.height = "auto"; }
    if (S.clearContextChips) S.clearContextChips();
    S.pastedAttachments = [];
    if (S.renderAttachments) S.renderAttachments();
  };

  S.handleQueueState = function (msg) {
    if (!msg || !msg.tabId) return;
    S.tabQueues[msg.tabId] = {
      status: msg.status || "active", pauseReason: msg.pauseReason,
      items: Array.isArray(msg.items) ? msg.items : [], errorMessage: msg.errorMessage,
    };
    if (msg.errorCode === "QUEUE_FULL" && S.lastPendingQueueDraft && S.setInputText && S.isInputEmpty && S.isInputEmpty()) {
      S.setInputText(S.lastPendingQueueDraft);
    }
    if (!msg.errorCode) S.lastPendingQueueDraft = "";
    if (msg.tabId === S.activeTabId) S.renderQueuePanel(msg.tabId);
  };

  function bindHeaderEvents() {
    var toggle = document.getElementById("queue-toggle");
    var resumeBtn = document.getElementById("queue-resume-btn");
    var clearBtn = document.getElementById("queue-clear-btn");
    if (toggle) toggle.addEventListener("click", function () { collapsed = !collapsed; S.renderQueuePanel(S.activeTabId); });
    if (resumeBtn) resumeBtn.addEventListener("click", function () {
      if (S.activeTabId) S.vscode.postMessage({ type: "chat:queueResume", tabId: S.activeTabId });
    });
    if (clearBtn) clearBtn.addEventListener("click", function () {
      var snap = S.tabQueues[S.activeTabId] || { items: [] };
      if (snap.items.length > 1 && !clearArmed) {
        clearArmed = true; clearBtn.textContent = "Confirm clear?";
        clearConfirmTimer = setTimeout(function () { clearArmed = false; clearBtn.textContent = "Clear"; }, 3000);
        return;
      }
      clearArmed = false; clearBtn.textContent = "Clear";
      if (clearConfirmTimer) clearTimeout(clearConfirmTimer);
      if (S.activeTabId) S.vscode.postMessage({ type: "chat:queueClear", tabId: S.activeTabId });
    });
  }

  bindHeaderEvents();
})();
