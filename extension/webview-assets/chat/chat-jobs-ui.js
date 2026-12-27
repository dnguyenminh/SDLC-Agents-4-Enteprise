/**
 * Chat Panel — Durable Background Jobs sidebar row & Pause/Resume/Cancel popup.
 * Mirrors chat-harness-config.js (plain JS, zero bundler step).
 */
(function () {
  "use strict";
  var S = window.ChatState = window.ChatState || {};
  var DISMISS_KEY = "oc_dismissed_jobs_v1";
  var jobs = [];
  var dismissedIds = loadDismissed();

  function loadDismissed() {
    try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || "{}") || {}; } catch (e) { return {}; }
  }

  function saveDismissed() {
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(dismissedIds)); } catch (e) { /* ignore */ }
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pctOf(j) {
    if (!j || !j.total) return 0;
    return Math.min(100, Math.round((j.cursor / j.total) * 100));
  }

  function displayStatus(j) {
    if (j.status === "completed" && j.failed > 0) {
      return j.succeeded === 0 ? "failed" : "completed with errors";
    }
    return j.status;
  }

  function friendlyReason(raw) {
    var s = String(raw || "");
    var m = s.match(/"text"\s*:\s*"([^"]+)"/);
    if (m) s = m[1];
    s = s.replace(/\s*\u2014\s*the MCP bridge call failed[\s\S]*$/i, "").replace(/^Error invoking '[^']+':\s*(Tool failed:\s*)?/i, "").replace(/^Error:\s*/i, "").trim();
    if (/string is too long for tsvector/i.test(s)) return "Chunk vượt giới hạn tsvector (> 1 MB, thường do ảnh base64 nhúng trong markdown)";
    if (/aborted due to timeout|timed out/i.test(s)) return "Timeout chờ backend xử lý";
    if (/tool is not connected/i.test(s)) return "Chưa kết nối MCP server (code-intel)";
    if (/FORBIDDEN:\s*Access denied/i.test(s)) return "Bị từ chối quyền truy cập (" + (s.match(/\(([A-Z_]+)\)/) || [, "FORBIDDEN"])[1] + ")";
    return s.length > 140 ? s.slice(0, 140) + "\u2026" : s;
  }

  function renderErrorGroups(j) {
    var groups = Array.isArray(j.errorGroups) ? j.errorGroups : [];
    if (!groups.length) return "";
    var merged = {};
    var order = [];
    for (var i = 0; i < groups.length; i++) {
      var key = friendlyReason(groups[i].reason);
      if (merged[key] == null) { merged[key] = 0; order.push(key); }
      merged[key] += Number(groups[i].count) || 0;
    }
    return '<div class="oc-harness-hint" style="color:#f87171;margin-top:4px;">' +
      order.map(function (k) { return '<div><strong>' + merged[k] + '\u00d7</strong> ' + esc(k) + '</div>'; }).join("") + '</div>';
  }

  function renderRecentErrors(j) {
    var recent = Array.isArray(j.recentErrors) ? j.recentErrors : [];
    if (!recent.length) return "";
    var rows = recent.map(function (e) {
      return '<div style="padding:1px 0;"><code>' + esc(e.label || "(unknown)") + '</code> \u2014 ' + esc(friendlyReason(e.reason)) + '</div>';
    }).join("");
    return '<details open style="margin-top:5px;font-size:11px;color:#fca5a5;">' +
      '<summary style="cursor:pointer;user-select:none;">Failed files (' + recent.length + ')</summary>' +
      '<div style="max-height:110px;overflow:auto;margin-top:3px;">' + rows + '</div></details>';
  }

  function summaryText() {
    if (!jobs.length) return "Idle";
    var running = jobs.filter(function (j) { return j.status === "running" || j.status === "queued"; });
    if (running.length) return running.length + " running \u00b7 " + pctOf(running[0]) + "%";
    var paused = jobs.filter(function (j) { return j.status === "paused"; });
    if (paused.length) return paused.length + " paused \u00b7 " + pctOf(paused[0]) + "%";
    var latest = jobs[0];
    return displayStatus(latest) + " \u00b7 " + latest.cursor + "/" + latest.total;
  }

  function renderSidebarRow() {
    var el = document.getElementById("oc-jobs-val");
    if (el) el.textContent = summaryText();
  }

  function sendAction(action, jobId) {
    if (S.vscode && S.vscode.postMessage) {
      S.vscode.postMessage({ type: "chat:jobAction", action: action, jobId: jobId });
    }
  }

  function buildJobCard(j) {
    var pct = pctOf(j);
    var isActive = j.status === "running" || j.status === "queued";
    var canResume = j.status === "paused" || j.status === "failed" || j.status === "cancelled";
    var actions = "";
    if (isActive) {
      actions += '<button type="button" class="oc-harness-btn" data-job-action="pause" data-job-id="' + esc(j.id) + '">Pause</button>';
      actions += '<button type="button" class="oc-harness-btn" data-job-action="cancel" data-job-id="' + esc(j.id) + '">Cancel</button>';
    } else if (canResume && j.cursor < j.total) {
      actions += '<button type="button" class="oc-harness-btn primary" data-job-action="resume" data-job-id="' + esc(j.id) + '">Resume</button>';
      if (j.status === "paused") {
        actions += '<button type="button" class="oc-harness-btn" data-job-action="cancel" data-job-id="' + esc(j.id) + '">Cancel</button>';
      }
    }
    var errHtml = renderErrorGroups(j) + renderRecentErrors(j);
    if (!errHtml && j.lastError) {
      errHtml = '<div class="oc-harness-hint" style="color:#f87171;">' +
        (j.lastErrorItem ? '<strong>' + esc(j.lastErrorItem) + '</strong>: ' : 'Last error: ') + esc(j.lastError) + '</div>';
    }
    return '<div class="oc-harness-field" style="padding:8px 0;border-bottom:1px solid var(--vscode-panel-border,rgba(128,128,128,0.25));">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
      '<strong>' + esc(j.kind) + '</strong>' +
      '<span class="oc-ctx-label">' + esc(displayStatus(j)) + ' \u00b7 ' + pct + '%</span>' +
      '</div>' +
      '<div class="oc-harness-hint">' + esc(j.id) + '</div>' +
      '<div style="height:6px;background:rgba(128,128,128,0.25);border-radius:3px;overflow:hidden;margin:6px 0;">' +
      '<div style="width:' + pct + '%;height:100%;background:var(--vscode-progressBar-background,#2563eb);"></div>' +
      '</div>' +
      '<div class="oc-harness-hint">' + j.cursor + '/' + j.total +
      ' (ok: ' + j.succeeded + ', skip: ' + j.skipped + ', fail: ' + j.failed + ')</div>' +
      errHtml +
      (actions ? '<div class="oc-harness-actions" style="margin-top:6px;">' + actions + '</div>' : "") +
      '</div>';
  }

  function buildPopupHtml() {
    if (!jobs.length) {
      return '<div class="oc-harness-hint">No durable background jobs yet.</div>';
    }
    var hasFinished = jobs.some(function (j) { return j.status === "completed" || j.status === "failed" || j.status === "cancelled"; });
    var header = hasFinished
      ? '<div class="oc-harness-actions" style="margin-bottom:8px;justify-content:flex-end;"><button type="button" class="oc-harness-btn" data-job-action="clearFinished" data-job-id="__all__">Clear finished</button></div>'
      : "";
    return header + jobs.map(buildJobCard).join("");
  }

  function ensureBanner() {
    var existing = document.getElementById("oc-jobs-banner");
    if (existing) return existing;
    var main = document.getElementById("chat-main");
    if (!main) return null;
    var banner = document.createElement("div");
    banner.id = "oc-jobs-banner";
    banner.style.cssText = "display:none;padding:8px 12px;margin:0 12px 6px;border-radius:6px;border:1px solid var(--vscode-panel-border,rgba(128,128,128,0.3));background:var(--vscode-editorWidget-background,rgba(30,41,59,0.9));font-size:12px;";
    var anchor = document.getElementById("context-notice") || document.getElementById("chat-input-area");
    if (anchor && anchor.parentNode === main) main.insertBefore(banner, anchor);
    else main.appendChild(banner);
    return banner;
  }

  function bindActionButtons(container) {
    if (!container) return;
    var btns = container.querySelectorAll("[data-job-action]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () {
        var action = this.getAttribute("data-job-action");
        var jobId = this.getAttribute("data-job-id");
        if (action === "dismiss" && jobId) {
          dismissedIds[jobId] = true;
          saveDismissed();
          renderBanner();
          return;
        }
        if (action && jobId) sendAction(action, jobId);
      });
    }
  }

  function renderBanner() {
    var banner = ensureBanner();
    if (!banner) return;
    var visible = jobs.filter(function (j) {
      if (j.ownerTabId && S.activeTabId && j.ownerTabId !== S.activeTabId) return false;
      var isActive = j.status === "running" || j.status === "queued" || j.status === "paused";
      return isActive || !dismissedIds[j.id];
    });
    if (!visible.length) {
      banner.style.display = "none";
      banner.innerHTML = "";
      return;
    }
    var j = visible[0];
    var pct = pctOf(j);
    var isActive = j.status === "running" || j.status === "queued";
    var isPaused = j.status === "paused";
    var barColor = (j.status === "failed" || (j.status === "completed" && j.failed > 0 && j.succeeded === 0)) ? "#ef4444" : (j.status === "completed" ? (j.failed > 0 ? "#f59e0b" : "#22c55e") : "var(--vscode-progressBar-background,#2563eb)");
    var statusLabel = displayStatus(j);
    var btns = "";
    if (isActive) {
      btns = '<button type="button" class="oc-harness-btn" data-job-action="pause" data-job-id="' + esc(j.id) + '">Pause</button>' +
        '<button type="button" class="oc-harness-btn" data-job-action="cancel" data-job-id="' + esc(j.id) + '">Cancel</button>';
    } else if (isPaused && j.cursor < j.total) {
      btns = '<button type="button" class="oc-harness-btn primary" data-job-action="resume" data-job-id="' + esc(j.id) + '">Resume</button>' +
        '<button type="button" class="oc-harness-btn" data-job-action="cancel" data-job-id="' + esc(j.id) + '">Cancel</button>';
    } else {
      btns = '<button type="button" class="oc-harness-btn" data-job-action="dismiss" data-job-id="' + esc(j.id) + '" title="Dismiss">\u00d7</button>';
    }
    banner.style.display = "block";
    banner.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
      '<span><strong>' + esc(j.kind) + '</strong> \u00b7 ' + esc(statusLabel) + ' \u00b7 ' + j.cursor + '/' + j.total + ' (' + pct + '%)</span>' +
      '<span style="display:flex;gap:6px;align-items:center;">' + btns + '</span>' +
      '</div>' +
      '<div style="height:5px;background:rgba(128,128,128,0.25);border-radius:3px;overflow:hidden;margin:6px 0 4px;">' +
      '<div style="width:' + pct + '%;height:100%;background:' + barColor + ';transition:width 0.25s ease;"></div>' +
      '</div>' +
      '<div class="oc-harness-hint">' + esc(j.id) + ' \u2014 ok: ' + j.succeeded + ', skip: ' + j.skipped + ', fail: ' + j.failed +
      (j.lastError && !(Array.isArray(j.errorGroups) && j.errorGroups.length) && !(Array.isArray(j.recentErrors) && j.recentErrors.length) ? ' \u00b7 Failed: ' + (j.lastErrorItem ? '<strong>' + esc(j.lastErrorItem) + '</strong> \u2014 ' : '') + esc(j.lastError) : '') + '</div>' +
      renderErrorGroups(j) + renderRecentErrors(j);
    bindActionButtons(banner);
  }

  function bindPopupButtons() {
    bindActionButtons(document.getElementById("oc-popup-content"));
  }

  function requestRefresh() {
    if (S.vscode && S.vscode.postMessage) {
      S.vscode.postMessage({ type: "chat:jobsRefresh" });
    }
  }

  function openJobsPopup() {
    if (!S.openSidebarPopup) return;
    requestRefresh();
    S.openSidebarPopup("Background Jobs", buildPopupHtml(), "jobs");
    bindPopupButtons();
  }

  S.renderJobsBanner = renderBanner;

  S.dismissFinishedJobs = function () {
    for (var i = 0; i < jobs.length; i++) {
      var j = jobs[i];
      if (j.status !== "running" && j.status !== "queued" && j.status !== "paused") {
        dismissedIds[j.id] = true;
      }
    }
    saveDismissed();
    sendAction("clearFinished", "");
    renderBanner();
  };

  S.updateJobsState = function (nextJobs) {
    jobs = Array.isArray(nextJobs) ? nextJobs : [];
    renderSidebarRow();
    renderBanner();
    var popup = document.getElementById("oc-sidebar-popup");
    var title = document.getElementById("oc-popup-title");
    if (popup && !popup.classList.contains("hidden") && title && title.textContent === "Background Jobs") {
      var content = document.getElementById("oc-popup-content");
      if (content) {
        content.innerHTML = buildPopupHtml();
        bindPopupButtons();
      }
    }
  };

  function init() {
    var row = document.getElementById("oc-sb-jobs");
    if (row) row.addEventListener("click", openJobsPopup);
    renderSidebarRow();
    requestRefresh();
  }

  init();
})();
