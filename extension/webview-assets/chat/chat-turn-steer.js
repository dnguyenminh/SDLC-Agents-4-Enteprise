/**
 * SA4E-482 — Mid-Turn Steer Webview UI (NOT KSA-240 chat-steering.js!).
 * SEC-08: ZERO innerHTML usage — all dynamic content uses textContent / DOM APIs.
 * OI-01: canonical names `chat:cancelSteer`, `moved_to_queue`, `not_injected`.
 */
(function () {
  "use strict";
  var S = window.ChatState;
  var BADGE_LABELS = {
    pending: "Pending injection",
    injected: "Injected into turn",
    moved_to_queue: "Moved to queue",
    not_injected: "Not injected",
    cancelled: "Cancelled",
  };
  S.steerRecords = S.steerRecords || {};

  function nextUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "steer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  function makeBtn(cls, label, ariaLabel, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = cls;
    btn.textContent = label;
    btn.setAttribute("aria-label", ariaLabel);
    btn.addEventListener("click", onClick);
    return btn;
  }

  function mapComposerAttachments() {
    var list = S.pastedAttachments || [];
    return list.map(function (att) {
      var mime = att.mimeType || (att.type === "image" ? "image/png" : "application/octet-stream");
      return { name: att.name || "attachment", type: mime, size: Number(att.size) || 0, uri: att.dataUrl || att.uri || "" };
    });
  }

  function createSteerBubble(rec) {
    var card = document.createElement("div");
    card.className = "oc-steer-msg";
    card.setAttribute("data-steer-id", rec.steerId);
    card.setAttribute("data-tab-id", rec.tabId);

    var meta = document.createElement("div");
    meta.className = "steer-meta-row";
    var title = document.createElement("span");
    title.textContent = "Steered into current turn";
    var badge = document.createElement("span");
    badge.className = "steer-badge steer-badge-" + rec.status;
    badge.textContent = BADGE_LABELS[rec.status] || rec.status;
    badge.setAttribute("role", "status");
    badge.setAttribute("aria-live", "polite");
    var actions = document.createElement("span");
    actions.className = "steer-actions";
    actions.appendChild(makeBtn("steer-cancel-btn", "Cancel", "Cancel pending steer", function () {
      S.cancelPendingSteer(rec.tabId, rec.steerId);
    }));
    meta.appendChild(title);
    meta.appendChild(badge);
    meta.appendChild(actions);

    var body = document.createElement("div");
    body.className = "steer-body";
    body.textContent = rec.text;
    card.appendChild(meta);
    card.appendChild(body);
    appendSteerAttachments(card, rec);
    return card;
  }

  function appendSteerAttachments(card, rec) {
    if (rec.context && rec.context.length > 0) {
      var pill = document.createElement("span");
      pill.className = "queue-meta-pill";
      pill.textContent = rec.context.length + " context item" + (rec.context.length === 1 ? "" : "s");
      card.appendChild(pill);
    }
    if (!rec.attachments || rec.attachments.length === 0) return;
    var row = document.createElement("div");
    row.className = "oc-user-images";
    for (var i = 0; i < rec.attachments.length; i++) {
      var att = rec.attachments[i];
      if (att.type && att.type.indexOf("image/") === 0 && att.uri && att.type !== "image/svg+xml") {
        var img = document.createElement("img");
        img.src = att.uri;
        img.alt = att.name || "Attached image";
        row.appendChild(img);
      } else {
        var chip = document.createElement("span");
        chip.className = "queue-meta-pill";
        chip.textContent = att.name || "file";
        row.appendChild(chip);
      }
    }
    card.appendChild(row);
  }

  function updateSteerBubbleDom(rec, msg) {
    var selector = '.oc-steer-msg[data-steer-id="' + rec.steerId + '"][data-tab-id="' + rec.tabId + '"]';
    var card = document.querySelector(selector);
    if (!card) return;
    if (msg.status === "cancelled") { card.remove(); return; }
    var badge = card.querySelector(".steer-badge");
    if (badge) {
      badge.className = "steer-badge steer-badge-" + msg.status;
      badge.textContent = BADGE_LABELS[msg.status] || msg.status;
      badge.title = msg.reason || (msg.updatedAt || "");
    }
    var actions = card.querySelector(".steer-actions");
    if (!actions) return;
    actions.textContent = "";
    if (msg.status === "not_injected") {
      actions.appendChild(makeBtn("steer-retry-queue-btn", "Queue", "Add steer message to queue", function () {
        S.vscode.postMessage({
          type: "chat:queueAdd", tabId: rec.tabId, text: rec.text,
          context: rec.context, attachments: rec.attachments,
        });
        card.remove();
      }));
    }
  }

  S.sendSteerMessage = function () {
    if (S.isSubagentTab) return;
    var tabId = S.activeTabId;
    if (!tabId || !(S.tabRunning && S.tabRunning[tabId])) return;
    var text = S.getInputText ? S.getInputText().trim() : "";
    var attachments = mapComposerAttachments();
    if (!text && attachments.length === 0) return;
    var context = S.contextItems && S.contextItems.length > 0 ? S.contextItems.slice() : undefined;
    var rec = { steerId: nextUuid(), tabId: tabId, text: text, context: context, attachments: attachments, status: "pending" };
    S.steerRecords[tabId + ":" + rec.steerId] = rec;
    var container = document.getElementById("chat-messages");
    if (container) container.appendChild(createSteerBubble(rec));
    S.vscode.postMessage({
      type: "chat:steerMessage", steerId: rec.steerId, tabId: tabId,
      text: text, context: context, attachments: attachments.length > 0 ? attachments : undefined,
    });
    if (S.inputEl) { S.inputEl.textContent = ""; S.inputEl.style.height = "auto"; }
    if (S.clearContextChips) S.clearContextChips();
    S.pastedAttachments = [];
    if (S.renderAttachments) S.renderAttachments();
  };

  S.cancelPendingSteer = function (tabId, steerId) {
    S.vscode.postMessage({ type: "chat:cancelSteer", tabId: tabId, steerId: steerId });
  };

  S.handleSteerStatus = function (msg) {
    if (!msg || !msg.tabId || !msg.steerId) return;
    var rec = S.steerRecords[msg.tabId + ":" + msg.steerId];
    if (!rec) return;
    rec.status = msg.status;
    if ((msg.errorCode === "STEER_BUFFER_FULL" || msg.errorCode === "NO_ACTIVE_TURN") && rec.text && S.setInputText) {
      if (S.isInputEmpty && S.isInputEmpty()) S.setInputText(rec.text);
    }
    updateSteerBubbleDom(rec, msg);
  };
})();
