/**
 * Chat Panel — Left Subagent Rail: the RUN tier (SA4E-454 UI Polish).
 *
 * A coordinator tab can spawn subagents over SEVERAL chat turns; the old rail
 * flattened them all into "ROUND 1 / ROUND 2" so the subagents of an old turn
 * mixed with a new one. This module groups the subagents by CHAT TURN
 * (`runKey`), renders the newest turn FIRST (open by default), and lets each
 * run keep its OWN Round groups. Loaded BEFORE chat-subagent-rail.js.
 * Reads/writes window.ChatState.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  S.railOpenRuns = S.railOpenRuns || {};

  /** The run key of one subagent tab (legacy tabs fall back to turn 0). */
  S.runKeyOf = function (tab) {
    return (tab && tab.runKey) || ((tab && tab.parentTabId) || "root") + "::0";
  };

  /** `HH:mm` today, `dd/MM HH:mm` otherwise; "" when the timestamp is unusable. */
  S.fmtRunTime = function (ts) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
    var now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return sameDay ? hm : pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + " " + hm;
  };

  /** The full local date+time of a run (the tooltip of the run head). */
  function fullRunTime(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  /** The run metadata of one tab (with the legacy-tab fallback). */
  function runMetaOf(tab) {
    var parent = tab.parentTabId ? S.getTab(tab.parentTabId) : null;
    return {
      runKey: S.runKeyOf(tab),
      runTimestamp: tab.runTimestamp || tab.createdAt || "",
      runPrompt: tab.runPrompt || (parent && parent.name) || "Lần chat trước",
      runPromptFull: tab.runPromptFull || tab.runPrompt || "",
    };
  }

  /** Group subagents by run, newest run first (tie-break: reverse appearance). */
  S.computeRuns = function (subs) {
    var map = {};
    var order = [];
    for (var i = 0; i < subs.length; i++) {
      var meta = runMetaOf(subs[i]);
      if (!map[meta.runKey]) {
        map[meta.runKey] = { runKey: meta.runKey, runTimestamp: meta.runTimestamp, runPrompt: meta.runPrompt, runPromptFull: meta.runPromptFull, tabs: [] };
        order.push(meta.runKey);
      }
      map[meta.runKey].tabs.push(subs[i]);
    }
    var runs = order.map(function (k) { return map[k]; });
    runs.sort(function (a, b) {
      var byTime = (b.runTimestamp || "").localeCompare(a.runTimestamp || "");
      return byTime !== 0 ? byTime : order.indexOf(b.runKey) - order.indexOf(a.runKey);
    });
    return runs;
  };

  /** Open by default: a user toggle wins; a filter auto-opens matching runs. */
  S.isRunOpen = function (run, index, hasMatching) {
    var toggled = S.railOpenRuns[run.runKey];
    if (toggled !== undefined) return toggled;
    if (S.railFilter !== "all") return hasMatching;
    return index === 0;
  };

  /** The `.subagent-run-head` button (time · prompt (count) + the toggle). */
  function buildRunHead(run, open, count) {
    var head = document.createElement("button");
    head.type = "button";
    head.className = "subagent-run-head";
    var timePart = S.fmtRunTime(run.runTimestamp);
    head.textContent = (open ? "▾ " : "▸ ") + (timePart ? timePart + " · " : "") + run.runPrompt + " (" + count + ")";
    var full = fullRunTime(run.runTimestamp);
    head.title = (full ? full : "") + (run.runPromptFull ? (full ? "\n" : "") + run.runPromptFull : "");
    head.addEventListener("click", function () {
      S.railOpenRuns[run.runKey] = !open;
      S.renderSubagentRail();
    });
    return head;
  }

  /**
   * Build ONE `.subagent-run` container: head + body. The body keeps its DOM
   * nodes even when collapsed (`display: none`) so `querySelectorAll` and the
   * in-place `updateSubagentRailItem` never break. `bodyEls` are the Round
   * groups of this run (built by chat-subagent-rail.js).
   */
  S.buildRunContainer = function (run, open, bodyEls) {
    var g = document.createElement("div");
    g.className = "subagent-run";
    g.setAttribute("data-run-key", run.runKey);
    g.appendChild(buildRunHead(run, open, run.tabs.length));
    var body = document.createElement("div");
    body.className = "subagent-run-body";
    body.style.display = open ? "" : "none";
    var parts = bodyEls || [];
    for (var i = 0; i < parts.length; i++) body.appendChild(parts[i]);
    g.appendChild(body);
    return g;
  };
})();
