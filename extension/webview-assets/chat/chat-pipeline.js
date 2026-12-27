/**
 * Chat Panel — Pipeline Messages
 * Pipeline status line, approval card (gate checkpoints), resume prompt,
 * error bubbles (persisted for exports), server status indicator.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var vscode = S.vscode;
  var messagesEl = S.messagesEl;
  var statusEl = S.statusEl;

  // === Pipeline Status ===
  S.handlePipelineStatus = function (msg) {
    if (msg.status === "running") {
      S.setWorking(true, msg.ticketKey + " \u2014 " + msg.phase);
    } else if (msg.status === "completed" || msg.status === "cancelled" || msg.status === "failed") {
      S.setWorking(false);
    }
    var statusText = msg.ticketKey
      ? msg.ticketKey + " \u2014 " + msg.phase + " (" + msg.status + ")"
      : msg.status;
    S.appendMessage("system", statusText);
  };

  // === Approval Card ===
  S.renderApprovalCard = function (checkpoint) {
    S.showMessages();
    S.setWorking(false);
    var card = document.createElement("div");
    card.className = "approval-card";

    var title = document.createElement("h4");
    title.textContent = checkpoint.gateId + ": " + checkpoint.summary;
    card.appendChild(title);

    if (checkpoint.criteria && checkpoint.criteria.length > 0) {
      var ul = document.createElement("ul");
      for (var i = 0; i < checkpoint.criteria.length; i++) {
        var li = document.createElement("li");
        li.textContent = checkpoint.criteria[i];
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }

    var actions = document.createElement("div");
    actions.className = "actions";

    var approveBtn = document.createElement("button");
    approveBtn.className = "approve";
    approveBtn.textContent = "Approve";
    approveBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "chat:approvalAction", decision: "approve" });
      card.remove();
      S.appendMessage("system", "Approved \u2014 continuing pipeline...");
      S.setWorking(true);
    });

    var reviseBtn = document.createElement("button");
    reviseBtn.className = "revise";
    reviseBtn.textContent = "Revise";
    reviseBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "chat:approvalAction", decision: "revise" });
      card.remove();
      S.appendMessage("system", "Revision requested \u2014 re-running phase...");
      S.setWorking(true);
    });

    var rejectBtn = document.createElement("button");
    rejectBtn.className = "reject";
    rejectBtn.textContent = "Reject";
    rejectBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "chat:approvalAction", decision: "reject" });
      card.remove();
      S.appendMessage("system", "Rejected \u2014 pipeline stopped.");
    });

    actions.appendChild(approveBtn);
    actions.appendChild(reviseBtn);
    actions.appendChild(rejectBtn);
    card.appendChild(actions);
    messagesEl.appendChild(card);
    S.scrollToBottom();
  };

  // === Resume Prompt ===
  S.renderResumePrompt = function (msg) {
    S.showMessages();
    var prompt = document.createElement("div");
    prompt.className = "resume-prompt";

    var p = document.createElement("p");
    p.textContent = "Pipeline paused: " + msg.ticketKey + " \u2014 " + msg.phase;
    prompt.appendChild(p);

    var resumeBtn = document.createElement("button");
    resumeBtn.textContent = "Resume";
    resumeBtn.addEventListener("click", function () {
      var activeTab = S.getTab ? S.getTab(S.activeTabId) : null;
      var runId = msg.runId || (activeTab && activeTab.engineRunId) || undefined;
      var payload = { type: "chat:resumePipeline", threadId: msg.threadId };
      if (runId) payload.runId = runId;
      vscode.postMessage(payload);
      prompt.remove();
      S.setWorking(true, "Resuming...");
    });

    var freshBtn = document.createElement("button");
    freshBtn.textContent = "Start Fresh";
    freshBtn.addEventListener("click", function () {
      vscode.postMessage({ type: "chat:startFresh" });
      prompt.remove();
    });

    prompt.appendChild(resumeBtn);
    prompt.appendChild(freshBtn);
    messagesEl.appendChild(prompt);
    S.scrollToBottom();
  };

  // === Error ===
  S.renderError = function (msg) {
    // SA4E-391 cross-tab routing: an error belongs to the tab that PRODUCED
    // the turn (host stamps originTabId), not whichever tab is viewed now.
    // Append to the owning tab's model always; only reveal the transcript when
    // that tab is the one on screen (background errors stay data-only, exactly
    // like background stream chunks — see chat-tabroute.js).
    var targetTabId = S.getMessageTargetTabId(msg);
    // Errors persist as an "error" block (diagnostic gold for export) via the
    // single flat-renderer append — no manual push (avoids double-add).
    // appendBlock handles the active-tab DOM gate (data-only for a background
    // tab), so no separate showMessages() call is needed here.
    // SA4E-454 1D-3: retryable:true persists on the entry so chat-render.js
    // attaches the "Thử lại / Continue" button to this block.
    S.appendBlock(targetTabId, {
      role: "error",
      content: msg.message,
      retryable: !!msg.retryable,
      timestamp: new Date().toISOString(),
    });
  };

  // === Retry (SA4E-454 1D-3) ===
  // Resend the LAST user prompt through the REAL send path (the same
  // chat:userMessage postMessage a typed message uses).
  S.retryLastPrompt = function () {
    // SA4E-454 review fix: read the last USER message of the ACTIVE tab from
    // its own transcript (tab.messages survives a webview reload); the
    // in-memory S.lastUserPrompt is only the fallback, so a retry on another
    // tab or after a reload can never resend the wrong tab's prompt.
    var text = "";
    var tab = S.getTab ? S.getTab(S.activeTabId) : null;
    var msgs = (tab && tab.messages) || [];
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (m && m.role === "user" && typeof m.content === "string" && m.content.trim()) {
        text = m.content;
        break;
      }
    }
    if (!text.trim()) text = S.lastUserPrompt || "";
    text = text.trim();
    if (!text || !S.sendMessage) return false;
    if (S.setInputText) S.setInputText(text);
    S.sendMessage();
    return true;
  };

  // === Server Status ===
  S.updateServerStatus = function (status) {
    statusEl.textContent = status;
    statusEl.className = "status " + status;
  };

  function rememberTabEngineRunId(tabId, runId) {
    if (!runId || typeof runId !== "string" || !S.getTab) return;
    var tab = S.getTab(tabId);
    if (tab && tab.engineRunId !== runId) {
      tab.engineRunId = runId;
      if (S.saveStateToDisk) S.saveStateToDisk();
    }
  }

  // === Durable Engine Events & Resync (SA4E-423 / SA4E-425) ===
  // SA4E-454 1D-3: every TERMINAL engine event unsticks the spinner —
  // RUN_FINISHED / RUN_FAILED / RUN_CANCELLED / STEP_FAILED / STEP_ENDED /
  // ERROR all clear the working bar and return (never re-activate it).
  var TERMINAL_ENGINE_EVENTS = {
    RUN_FINISHED: true, RUN_FAILED: true, RUN_CANCELLED: true,
    STEP_FAILED: true, STEP_ENDED: true, ERROR: true,
  };

  S.handleEngineEvent = function (msg) {
    var targetTabId = S.getMessageTargetTabId ? S.getMessageTargetTabId(msg) : S.activeTabId;
    var runId = msg.runId || (msg.data && msg.data.runId);
    rememberTabEngineRunId(targetTabId, runId);
    if (targetTabId !== S.activeTabId) return;
    if (msg.event && TERMINAL_ENGINE_EVENTS[msg.event]) { S.setWorking(false); return; }
    if (msg.event && msg.event !== "RUN_PINNED") S.setWorking(true, "Engine: " + msg.event);
  };

  S.handleEngineResync = function (msg) {
    var targetTabId = S.getMessageTargetTabId ? S.getMessageTargetTabId(msg) : S.activeTabId;
    rememberTabEngineRunId(targetTabId, msg.runId);
    var status = (msg.summary && msg.summary.runStatus) || "RESUMED";
    var tab = S.getTab ? S.getTab(targetTabId) : null;
    if (tab) tab.engineRunStatus = status;
    if (targetTabId !== S.activeTabId) return;
    S.setWorking(false);
    if (S.workingText) S.workingText.textContent = "Engine run resynced (" + status + ")";
  };
})();
