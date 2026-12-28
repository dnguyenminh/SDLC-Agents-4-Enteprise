/**
 * Chat Panel — in-chat approval card of a blocked `sandbox_exec` call
 * (DANGEROUS_ARG_FORBIDDEN: python -c, node -e …). Rendered INSIDE the chat
 * instead of an IDE modal dialog. Five answers, posted as chat:toolApproval
 * { toolId, decision, scope }:
 *   once      — Allow once
 *   session   — Allow in this chat session
 *   workspace — Allow in this workspace
 *   global    — Allow in all workspaces
 *   deny      — Deny (remembered for the session)
 * Depends on chat-core.js (S.vscode, S.messagesEl, S.scrollToBottom, S.setWorking).
 */
(function () {
  "use strict";
  var S = window.ChatState;

  /** The answer buttons, in display order. */
  var CHOICES = [
    { scope: "once", label: "Allow once", cls: "approve" },
    { scope: "session", label: "Allow in this chat session", cls: "approve" },
    { scope: "workspace", label: "Allow in this workspace", cls: "approve" },
    { scope: "global", label: "Allow in all workspaces", cls: "revise" },
    { scope: "deny", label: "Deny", cls: "reject" },
  ];

  /** One labelled row of the card (text only — never innerHTML). */
  function row(label, value, code) {
    var div = document.createElement("div");
    div.className = "tool-approval-row";
    var key = document.createElement("strong");
    key.textContent = label + ": ";
    var val = document.createElement(code ? "code" : "span");
    val.textContent = value;
    div.appendChild(key);
    div.appendChild(val);
    return div;
  }

  /** Replace the card with the decision line, then answer the host. */
  function answer(card, toolId, choice) {
    S.vscode.postMessage({
      type: "chat:toolApproval", toolId: toolId,
      decision: choice.scope === "deny" ? "reject" : "approve", scope: choice.scope,
    });
    var done = document.createElement("div");
    done.className = "tool-approval-done";
    done.textContent = (choice.scope === "deny" ? "\u2716 " : "\u2714 ") + choice.label;
    card.replaceChildren(card.firstChild, done);
    if (S.hideApprovalButtons) S.hideApprovalButtons();
  }

  /** The button bar of the card. */
  function actions(card, toolId) {
    var bar = document.createElement("div");
    bar.className = "actions";
    CHOICES.forEach(function (choice) {
      var btn = document.createElement("button");
      btn.className = choice.cls;
      btn.textContent = choice.label;
      btn.addEventListener("click", function () { answer(card, toolId, choice); });
      bar.appendChild(btn);
    });
    return bar;
  }

  /** Dismiss any unanswered tool-approval cards (e.g. user pressed Stop or turn ended). */
  S.dismissPendingToolApprovalCards = function (reason) {
    if (!S.messagesEl) return;
    var cards = S.messagesEl.querySelectorAll(".tool-approval-card[data-tool-id]");
    var label = reason || "Cancelled";
    var dismissed = 0;
    cards.forEach(function (card) {
      if (!card.querySelector(".actions")) return;
      var done = document.createElement("div");
      done.className = "tool-approval-done";
      done.textContent = "\u2716 " + label;
      card.replaceChildren(card.firstChild, done);
      dismissed++;
    });
    if (dismissed > 0 && S.hideApprovalButtons) S.hideApprovalButtons();
  };

  /**
   * Render the card of one chat:toolApprovalPending that carries `detail`.
   * @param msg { toolId, detail: { title, executable, cwd, args, rule } }
   */
  S.renderToolApprovalCard = function (msg) {
    var d = msg.detail || {};
    if (S.showMessages) S.showMessages();
    var card = document.createElement("div");
    card.className = "approval-card tool-approval-card";
    card.setAttribute("data-tool-id", msg.toolId);
    var title = document.createElement("h4");
    title.textContent = "\u26A0 " + (d.title || "Approval required: " + msg.toolName);
    card.appendChild(title);
    card.appendChild(row("Executable", d.executable || "", true));
    card.appendChild(row("Working dir", d.cwd || "", true));
    card.appendChild(row("Arguments", d.args || "", true));
    card.appendChild(actions(card, msg.toolId));
    S.messagesEl.appendChild(card);
    S.setWorking(true, "Waiting for your approval in the chat: " + (d.executable || msg.toolName));
    S.scrollToBottom();
  };
})();
