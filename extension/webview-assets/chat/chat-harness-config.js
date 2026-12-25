/**
 * Chat Panel — Harness Config sidebar row & popup.
 * Single source of truth: VS Code setting `sdlcAgents.harness.thinkingCapChars`.
 */
(function () {
  "use strict";
  var S = window.ChatState = window.ChatState || {};
  var currentCap = 0;

  function formatCap(val) {
    var n = typeof val === "number" && isFinite(val) && val > 0 ? Math.floor(val) : 0;
    return n === 0 ? "Cap: Auto" : "Cap: " + n.toLocaleString() + " chars";
  }

  function renderSidebarRow() {
    var el = document.getElementById("oc-harness-cap-val");
    if (el) el.textContent = formatCap(currentCap);
  }

  function saveCap(rawVal) {
    var parsed = Number(rawVal);
    var value = isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    currentCap = value;
    renderSidebarRow();
    if (S.vscode && S.vscode.postMessage) {
      S.vscode.postMessage({ type: "chat:setThinkingCapChars", value: value });
    }
    if (S.closeSidebarPopup) S.closeSidebarPopup();
  }

  function buildPopupHtml() {
    return '<div class="oc-harness-field">' +
      '<label for="oc-harness-cap-input" class="oc-ctx-label">Thinking cap (chars)</label>' +
      '<input id="oc-harness-cap-input" class="oc-harness-input" type="number" min="0" step="1000" value="' + currentCap + '" />' +
      '<div class="oc-harness-hint">0 = t\u1ef1 \u0111\u1ed9ng (16K\u21924,000 | 32K\u21928,000 | 64K\u219214,000 | \u2265128K\u2192kh\u00f4ng gi\u1edbi h\u1ea1n)</div>' +
      '<div class="oc-harness-hint">Setting: sdlcAgents.harness.thinkingCapChars</div>' +
      '</div>' +
      '<div class="oc-harness-actions">' +
      '<button type="button" id="oc-harness-reset-btn" class="oc-harness-btn">Reset Auto</button>' +
      '<button type="button" id="oc-harness-save-btn" class="oc-harness-btn primary">Save</button>' +
      '</div>';
  }

  function openHarnessPopup() {
    if (!S.openSidebarPopup) return;
    S.openSidebarPopup("Harness Config", buildPopupHtml(), "harness");
    var input = document.getElementById("oc-harness-cap-input");
    var saveBtn = document.getElementById("oc-harness-save-btn");
    var resetBtn = document.getElementById("oc-harness-reset-btn");
    if (saveBtn) saveBtn.addEventListener("click", function () { saveCap(input ? input.value : 0); });
    if (resetBtn) resetBtn.addEventListener("click", function () { saveCap(0); });
    if (input) {
      input.focus();
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") saveCap(input.value);
      });
    }
  }

  S.updateHarnessConfig = function (cfg) {
    if (!cfg || typeof cfg.thinkingCapChars !== "number") return;
    currentCap = cfg.thinkingCapChars > 0 ? Math.floor(cfg.thinkingCapChars) : 0;
    renderSidebarRow();
  };

  function init() {
    var row = document.getElementById("oc-sb-harness");
    if (row) row.addEventListener("click", openHarnessPopup);
    renderSidebarRow();
  }

  init();
})();
