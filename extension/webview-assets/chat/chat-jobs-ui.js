/**
 * Chat Panel — Durable Background Jobs sidebar row & Pause/Resume/Cancel popup.
 * Mirrors chat-harness-config.js (plain JS, zero bundler step).
 */
(function () {
  "use strict";
  var S = window.ChatState = window.ChatState || {};
  var jobs = [];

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

  function summaryText() {
    if (!jobs.length) return "Idle";
    var running = jobs.filter(function (j) { return j.status === "running" || j.status === "queued"; });
    if (running.length) return running.length + " running \u00b7 " + pctOf(running[0]) + "%";
    var paused = jobs.filter(function (j) { return j.status === "paused"; });
    if (paused.length) return paused.length + " paused \u00b7 " + pctOf(paused[0]) + "%";
    var latest = jobs[0];
    return latest.status + " \u00b7 " + latest.cursor + "/" + latest.total;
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
    }
    var errHtml = j.lastError
      ? '<div class="oc-harness-hint" style="color:#f87171;">Last error: ' + esc(j.lastError) + '</div>'
      : "";
    return '<div class="oc-harness-field" style="padding:8px 0;border-bottom:1px solid var(--vscode-panel-border,rgba(128,128,128,0.25));">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
      '<strong>' + esc(j.kind) + '</strong>' +
      '<span class="oc-ctx-label">' + esc(j.status) + ' \u00b7 ' + pct + '%</span>' +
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
    return jobs.map(buildJobCard).join("");
  }

  function bindPopupButtons() {
    var content = document.getElementById("oc-popup-content");
    if (!content) return;
    var btns = content.querySelectorAll("[data-job-action]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () {
        var action = this.getAttribute("data-job-action");
        var jobId = this.getAttribute("data-job-id");
        if (action && jobId) sendAction(action, jobId);
      });
    }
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

  S.updateJobsState = function (nextJobs) {
    jobs = Array.isArray(nextJobs) ? nextJobs : [];
    renderSidebarRow();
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
