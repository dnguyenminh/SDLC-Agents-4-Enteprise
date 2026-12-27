/**
 * Chat Panel — Core (KSA-210 + KSA-240)
 * Shared namespace for all chat modules. The original chat.js was a single
 * IIFE; the 200-line file standard split it into cohesive modules that
 * communicate through window.ChatState (plain browser JS, no bundler).
 * The full load order is declared in ChatHtmlBuilder.ts.
 */
(function () {
  "use strict";

  var vscode = acquireVsCodeApi();
  window.__vscode = vscode;

  // === Shared namespace: state + DOM refs + utilities ===
  var S = (window.ChatState = {});
  S.vscode = vscode;

  // --- DOM References ---
  S.messagesEl = document.getElementById("chat-messages");
  S.inputEl = document.getElementById("chat-input");
  S.sendBtn = document.getElementById("send-btn");
  S.statusEl = document.getElementById("status-indicator");
  S.welcomeEl = document.getElementById("welcome-state");
  S.workingBar = document.getElementById("working-bar");
  S.workingText = document.getElementById("working-text");
  S.cancelBtn = document.getElementById("cancel-btn");
  S.followBtn = document.getElementById("follow-btn");
  S.approveBtn = document.getElementById("approve-btn");
  S.rejectBtn = document.getElementById("reject-btn");
  S.stopBtn = document.getElementById("stop-btn");
  S.ctxBtn = document.getElementById("ctx-btn");
  S.attachBtn = document.getElementById("attach-btn");
  S.modelBtn = document.getElementById("model-btn");
  S.modelLabel = document.getElementById("model-label");
  S.modelDropdown = document.getElementById("model-dropdown");
  S.contextMenu = document.getElementById("context-menu");
  S.autopilotToggle = document.getElementById("autopilot-toggle");
  S.inputChipsEl = document.getElementById("input-context-chips");
  S.tabBar = document.getElementById("tab-bar");
  S.tabAddBtn = document.getElementById("tab-add-btn");
  S.contextUsageIcon = document.getElementById("context-usage-icon");
  S.contextTooltip = document.getElementById("context-tooltip");
  // SA4E-454 dot 8.1 Muc 2: compact text label next to the arc gauge
  // ("35.1K / 128K (27%)") — updated on every tab:contextUpdate (null-safe).
  S.contextUsageLabel = document.getElementById("context-usage-label");
  // SA4E-454 1C: UX Context Notice banner (sits directly above the input
  // area) — real DOM refs so chat-context-usage.js can drive it.
  S.contextNotice = document.getElementById("context-notice");
  S.contextNoticeContent = document.getElementById("context-notice-content");
  S.contextNoticeDismiss = document.getElementById("context-notice-dismiss");
  S.contextFullWarning = document.getElementById("context-full-warning");
  S.fullNewTabLink = document.getElementById("full-new-tab");
  S.contextToast = document.getElementById("context-toast");
  S.toastText = document.getElementById("toast-text");
  S.toastDismiss = document.getElementById("toast-dismiss");
  S.inputAttachmentsEl = document.getElementById("input-attachments");
  S.inputWrapper = document.querySelector(".input-wrapper");
  S.steeringSection = document.getElementById("steering-section");
  S.steeringHeader = document.getElementById("steering-header");
  S.steeringList = document.getElementById("steering-list");
  S.steeringCount = document.getElementById("steering-count");
  S.slashPopup = document.getElementById("slash-popup");
  S.slashAgentsList = document.getElementById("slash-agents-list");
  S.slashSteeringList = document.getElementById("slash-steering-list");
  S.slashSkillsList = document.getElementById("slash-skills-list");

  // --- Shared mutable state (modules read/write through S) ---
  S.isStreaming = false;
  S.hasMessages = false;
  S.currentModel = "auto";
  // SA4E-454 dot 8 Muc 5: set from chat:models (msg.provider); buildPickerModels
  // falls back to it when the host omits per-model provider fields.
  S.currentProvider = "";
  S.currentMode = "autopilot";
  S.contextItems = [];
  S.toolCalls = {};
  S.messageHistory = [];
  S.historyIndex = -1;
  S.pendingInput = "";
  // Fix J: tool waiting for user consent (chat:toolApprovalPending) — Approve/Reject state.
  S.pendingApproval = null;

  // === Tab State (KSA-240) ===
  var defaultTabId = crypto.randomUUID();
  S.tabs = [{ id: defaultTabId, name: "Chat 1", messages: [], tokenCount: 0, maxTokens: 128000 }];
  S.activeTabId = defaultTabId;
  // SA4E-445 UI: per-tab running state (tabId → bool) so the working bar only
  // reflects the VIEWED tab and background tabs get their own running badge.
  S.tabRunning = {};
  S.tabLabel = {};
  // SA4E-445 UI: the tab whose turn the (single) working bar represents, so the
  // label names it and Cancel targets the RIGHT tab (not just the active one).
  S.workingTabId = null;
  S.tabCounter = 1;
  // SA4E-454 dot 8.1 Muc 3: MAX_TABS counts ROOT tabs only — subagent (worker)
  // tabs live in the Left Subagent Rail, not the tab bar, so 10 root sessions
  // are enough (1 coordinator + user sessions running in parallel).
  S.MAX_TABS = 10;
  // SA4E-454 dot 8.1 Muc 3: master-detail — rootTabId -> last viewed child tab.
  S.lastViewedByRoot = {};
  S.lastThreshold = "safe";

  // SA4E-381 Issue 2 (response routing): the tab a tab-scoped protocol
  // message belongs to. The host stamps originTabId at turn start on the
  // 5 tab-scoped types (streamChunk / streamComplete / toolCall /
  // toolCallUpdate / toolApprovalPending); messages without it belong to
  // the tab the user is viewing.
  S.getMessageTargetTabId = function (msg) {
    return (msg && msg.originTabId) ? msg.originTabId : S.activeTabId;
  };

  // Model selector state (populated from chat:models message)
  S.availableModels = [];
  S.supportsAuto = true;

  // Attachments state (paste + drag & drop)
  S.pastedAttachments = []; // { type, name, dataUrl }

  // Tool container state (KSA-247/KSA-290)
  S.activeToolContainer = null;

  // SA4E-371: response-cycle state — thinking+text+tools per model response
  // Cycle machinery (open/close/persist) lives in chat-cycle.js.
  S.currentCycle = null;
  S.cycleSeq = 0;

  // === Utilities ===
  // \x26 is "&" — written as an escape so the source survives transport
  // unchanged (named HTML entities in the original chat.js source).
  var messagesEl = S.messagesEl;
  S.escapeHtml = function (str) {
    return (str || "").replace(/&/g, "\x26amp;").replace(/</g, "\x26lt;").replace(/>/g, "\x26gt;");
  };

  // SA4E-454 dot 8.1 Muc 2/3: compact token text "35.1K / 128K (27%)" shared by
  // the header label (chat-context-usage.js) and the subagent rail meta.
  // SA4E-454 dot 8.5 Muc 7: an UNKNOWN window shows "0 / —" — never a fake 128K.
  S.fmtCompactTokens = function (tokenCount, maxTokens) {
    function k(n) {
      if (n >= 1000) {
        var v = n / 1000;
        return (Math.round(v * 10) / 10).toString().replace(/\.0$/, "") + "K";
      }
      return String(Math.round(n));
    }
    if (!(maxTokens > 0)) return k(tokenCount || 0) + " / \u2014";
    var pct = maxTokens > 0 ? Math.min(100, Math.round((tokenCount / maxTokens) * 100)) : 0;
    return k(tokenCount || 0) + " / " + k(maxTokens || 0) + " (" + pct + "%)";
  };

  S.scrollToBottom = function () {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  };

  // Scroll-to-bottom button (floating, shows when user scrolls up)
  S.initScrollToBottomButton = function () {
    var messagesEl = S.messagesEl;
    var btn = document.createElement("button");
    btn.id = "scroll-to-bottom-btn";
    btn.className = "scroll-to-bottom-btn";
    btn.title = "Cuộn xuống cuối";
    btn.innerHTML = "↓";
    btn.setAttribute("aria-label", "Cuộn xuống cuối");
    btn.style.display = "none";
    btn.addEventListener("click", function () {
      S.scrollToBottom();
    });
    document.body.appendChild(btn);

    var hideTimer;
    messagesEl.addEventListener("scroll", function () {
      var gap = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
      if (gap > 100) {
        btn.style.display = "flex";
        clearTimeout(hideTimer);
      } else {
        // Delay hiding to avoid flicker
        clearTimeout(hideTimer);
        hideTimer = setTimeout(function () { btn.style.display = "none"; }, 300);
      }
    });
  };
})();