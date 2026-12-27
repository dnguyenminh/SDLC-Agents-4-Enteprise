/**
 * Chat Panel — Context Usage Icon + Context Notice Banner/Pill (SA4E-454 1C)
 * Arc gauge, Kiro-style tooltip breakdown, threshold pulse + toast,
 * full-context warning, Amber Warning Banner (≤16384), Info Pill (16385..32768).
 * Reads/writes window.ChatState.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var contextUsageIcon = S.contextUsageIcon;
  var contextTooltip = S.contextTooltip;
  // SA4E-454 dot 8.1 Muc 2: compact text label next to the arc (null-safe).
  var contextUsageLabel = S.contextUsageLabel || document.getElementById("context-usage-label");
  var contextFullWarning = S.contextFullWarning;
  var fullNewTabLink = S.fullNewTabLink;
  var contextToast = S.contextToast;
  var toastText = S.toastText;
  var toastDismiss = S.toastDismiss;

  var ARC_CIRCUMFERENCE = 50.27; // 2*PI*8

  var contextNotice = S.contextNotice;
  var contextNoticeContent = S.contextNoticeContent;
  var contextNoticeDismiss = S.contextNoticeDismiss;

  // Graceful degradation: elements may not exist in test environments
  var hasContextNotice = !!(contextNotice && contextNoticeContent && contextNoticeDismiss);

  // Storage key for dismissed notices per (tabId, modelId) + in-memory fallback
  var DISMISSED_KEY = "sdlc.context-notice.dismissed";
  var memDismissed = {};

  function getDismissed() {
    var out = {};
    try {
      var stored = localStorage.getItem(DISMISSED_KEY);
      if (stored) out = JSON.parse(stored) || {};
    } catch { /* ignore */ }
    for (var k in memDismissed) { if (Object.prototype.hasOwnProperty.call(memDismissed, k)) out[k] = memDismissed[k]; }
    return out;
  }

  function setDismissed(key, value) {
    memDismissed[key] = value;
    var dismissed = getDismissed();
    dismissed[key] = value;
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed)); } catch { /* ignore */ }
  }

  function getDismissKey(tabId, modelId) {
    return (tabId || S.activeTabId || "default") + "|" + (modelId || "unknown");
  }

  function isDismissed(tabId, modelId) {
    var dismissed = getDismissed();
    var resolvedTabId = tabId || S.activeTabId || "default";
    var resolvedModel = modelId;
    if (!resolvedModel && S.getTab) {
      var t = S.getTab(resolvedTabId);
      resolvedModel = t ? (t.modelId || t.model) : undefined;
    }
    return !!dismissed[getDismissKey(resolvedTabId, resolvedModel)] || !!dismissed[getDismissKey(resolvedTabId, "unknown")];
  }

  function dismissNotice(tabId, modelId) {
    setDismissed(getDismissKey(tabId, modelId), Date.now());
  }

  function getTier(maxTokens) {
    if (maxTokens <= 16384) return "small";
    if (maxTokens <= 32768) return "medium";
    return "large";
  }

  // SA4E-454 UI fix — compact token label for one breakdown slice.
  function fmtTokens(n) {
    return n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(n);
  }
  /**
   * SA4E-454 UI fix — one breakdown slice as "3.5K (3%)". A slice with real
   * tokens but pct rounded to 0 (a big 128K window) shows "<1%" with its token
   * count instead of a misleading bare "0%". No tokens → bare "0%".
   */
  function fmtPart(pct, tokens) {
    if (!tokens) return (pct || 0) + "%";
    if (!pct) return fmtTokens(tokens) + " (<1%)";
    return fmtTokens(tokens) + " (" + pct + "%)";
  }
  S.fmtPart = fmtPart; // exposed for unit tests

  S.updateContextIcon = function (tokenCount, maxTokens, breakdown, breakdownTokens) {
    if (maxTokens <= 0) return;
    var pct = Math.min(100, Math.round((tokenCount / maxTokens) * 100));
    var offset = ARC_CIRCUMFERENCE - (ARC_CIRCUMFERENCE * pct / 100);
    var arcEl = contextUsageIcon.querySelector(".arc-progress");

    // Update arc
    arcEl.setAttribute("stroke-dashoffset", offset.toString());

    // Determine threshold
    var ratio = pct / 100;
    var threshold = "safe";
    if (ratio >= 0.95) threshold = "full";
    else if (ratio >= 0.80) threshold = "critical";
    else if (ratio >= 0.60) threshold = "warning";

    // Update color class
    arcEl.className.baseVal = "arc-progress " + threshold;

    // SA4E-454 dot 8.1 Muc 2: compact realtime label "35.1K / 128K (27%)" —
    // visible in EVERY tab state (also when the tooltip breakdown is hidden).
    if (contextUsageLabel) {
      contextUsageLabel.textContent = S.fmtCompactTokens
        ? S.fmtCompactTokens(tokenCount, maxTokens)
        : tokenCount.toLocaleString() + " / " + maxTokens.toLocaleString() + " (" + pct + "%)";
      contextUsageLabel.className = "context-usage-label " + threshold;
    }

    // Tooltip — Kiro-style breakdown.
    // SA4E-454 m3 Bug #5: ALWAYS show the real token numbers alongside the
    // percentages (live SDK usage is the source of truth, not just a pct).
    var tokenLine = '<div style="margin-bottom:4px;color:var(--vscode-descriptionForeground)">' +
      tokenCount.toLocaleString() + " / " + maxTokens.toLocaleString() + " tokens</div>";
    if (breakdown) {
      var bt = breakdownTokens || {};
      contextTooltip.innerHTML =
        '<div style="font-weight:600;margin-bottom:4px;">Context Usage<span style="float:right">' + pct + '%</span></div>' +
        tokenLine +
        '<div>Conversation<span style="float:right">' + fmtPart(breakdown.conversation || 0, bt.conversation) + '</span></div>' +
        '<div>MCP tools<span style="float:right">' + fmtPart(breakdown.mcpTools || 0, bt.mcpTools) + '</span></div>' +
        '<div>Steering files<span style="float:right">' + fmtPart(breakdown.steering || 0, bt.steering) + '</span></div>';
    } else {
      contextTooltip.textContent = tokenCount.toLocaleString() + " / " + maxTokens.toLocaleString() + " tokens (" + pct + "%)";
    }

    // Pulse animation when crossing 80% boundary
    if (threshold === "critical" && S.lastThreshold !== "critical" && S.lastThreshold !== "full") {
      contextUsageIcon.classList.add("pulse");
      setTimeout(function() { contextUsageIcon.classList.remove("pulse"); }, 2000);
    }

    // Notification toast at 95%
    if (ratio >= 0.95 && S.lastThreshold !== "full") {
      toastText.textContent = "Context usage at " + pct + "% \u2014 consider starting a new tab";
      contextToast.classList.add("visible");
    } else if (ratio < 0.95 && contextToast) {
      // SA4E-454 dot 8.4.1 Muc 7 + dot 8.5 Muc 7.3: a fresh 0% tab HIDES the old
      // toast, but a 96%→97% tick (lastThreshold === "full") must KEEP it.
      contextToast.classList.remove("visible");
    }

    // Full warning in input area
    if (ratio >= 1.0) {
      contextFullWarning.classList.add("visible");
    } else {
      contextFullWarning.classList.remove("visible");
    }

    S.lastThreshold = threshold;
  };

  // === Context Notice Banner/Pill (SA4E-454 1C) ===
  // Thresholds: ≤16384 Amber warning, 16385..32768 Info pill, >32768 hidden.
  function hideNotice() {
    contextNotice.classList.remove("visible");
    contextNotice.classList.add("hidden");
  }

  S.updateContextNotice = function (maxTokens, tabId, modelId) {
    if (!contextNotice || !contextNoticeContent) return;
    if (!maxTokens || maxTokens <= 0 || maxTokens > 32768) {
      hideNotice();
      return;
    }
    // Already dismissed for this (tabId, modelId) pair
    if (isDismissed(tabId, modelId)) {
      hideNotice();
      return;
    }

    var noticeEl = contextNotice;
    var contentEl = contextNoticeContent;
    var shown = maxTokens.toLocaleString();

    // Medium tier (16385..32768) -> Info Pill (shows the REAL maxTokens)
    if (maxTokens > 16384) {
      noticeEl.classList.remove("amber-warning");
      noticeEl.classList.add("info-pill");
      contentEl.innerHTML =
        '<span class="context-notice-icon">&#x2139;</span>' +
        '<span class="context-notice-text">Context window: ' + shown + ' tokens (16K\u201332K tier). Consider a larger model for complex tasks.</span>';
      noticeEl.classList.remove("hidden");
      noticeEl.classList.add("visible");
      return;
    }

    // Small tier (≤16384) -> Amber Warning Banner (shows the REAL maxTokens)
    noticeEl.classList.remove("info-pill");
    noticeEl.classList.add("amber-warning");
    contentEl.innerHTML =
      '<span class="context-notice-icon">&#x26A0;</span>' +
      '<span class="context-notice-text">Small context window (' + shown + ' tokens max). Large tasks may hit limits.</span>';
    noticeEl.classList.remove("hidden");
    noticeEl.classList.add("visible");
  };

  // Dismiss handler (guard for test environments) — persists (tabId, modelId)
  if (hasContextNotice) {
    contextNoticeDismiss.addEventListener("click", function(e) {
      e.stopPropagation();
      var tab = S.getTab ? S.getTab(S.activeTabId) : null;
      var tabId = tab ? tab.id : S.activeTabId;
      var modelId = tab ? (tab.modelId || tab.model || "unknown") : "unknown";
      dismissNotice(tabId, modelId);
      hideNotice();
    });
  }

  // Toast dismiss
  toastDismiss.addEventListener("click", function() {
    contextToast.classList.remove("visible");
  });

  // Full warning "new tab" link
  fullNewTabLink.addEventListener("click", function() {
    S.createNewTab();
    contextFullWarning.classList.remove("visible");
  });

  // Click to show detailed breakdown (avoid postMessage loop)
  var lastClickDetail = { tokenCount: -1, maxTokens: -1, breakdown: null };
  contextUsageIcon.addEventListener("click", function(e) {
    e.stopPropagation();
    var tab = S.getTab ? S.getTab(S.activeTabId) : null;
    var tokenCount = tab ? tab.tokenCount : 0;
    var maxTokens = tab ? tab.maxTokens : 128000;
    var breakdown = tab ? tab.breakdown : null;
    var breakdownTokens = tab ? tab.breakdownTokens : null;
    if (tokenCount !== lastClickDetail.tokenCount || maxTokens !== lastClickDetail.maxTokens) {
      lastClickDetail = { tokenCount, maxTokens, breakdown };
    }
    var pct = maxTokens > 0 ? Math.min(100, Math.round(tokenCount / maxTokens * 100)) : 0;
    var fourPct = maxTokens > 0 ? Math.round(maxTokens * 0.04) : 0;
    var html = '<div style="font-weight:700;margin-bottom:8px">Context Details</div>' +
      '<div>' + tokenCount.toLocaleString() + ' / ' + maxTokens.toLocaleString() + ' tokens (' + pct + '%)</div>' +
      '<div style="margin-top:6px;color:var(--vscode-descriptionForeground)">4% of window = ' + fourPct.toLocaleString() + ' tokens</div>';
    if (breakdown) {
      var bt = breakdownTokens || {};
      html += '<div style="margin-top:8px">' +
        '<div>Conversation: ' + fmtPart(breakdown.conversation||0, bt.conversation) + '</div>' +
        '<div>MCP tools: ' + fmtPart(breakdown.mcpTools||0, bt.mcpTools) + '</div>' +
        '<div>Steering: ' + fmtPart(breakdown.steering||0, bt.steering) + '</div>' +
        '</div>';
    }
    // Simple alert-style detail for small-context safety (no tool calls)
    S.showToast && S.showToast(html, 4000);
  });
})();
