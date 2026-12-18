/**
 * Chat Panel — Left Subagent Rail (SA4E-454 dot 8.1 Muc 3)
 * Master-detail: the top tab bar shows ROOT sessions only; every spawned
 * subagent (worker/verifier) gets a live item here — status dot, compact
 * context usage "35.1K / 128K (27%)", tool count, unread dot. Clicking an
 * item switches the detail pane (#chat-main) to that subagent; a back bar
 * at the top of the detail pane returns to the coordinator (root) tab.
 * Reads/writes window.ChatState. Auto-hides when there is no subagent.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  var rail = document.getElementById("subagent-rail");
  var backBar = document.getElementById("subagent-back-bar");
  var backBtn = document.getElementById("subagent-back-btn");
  var backLabel = document.getElementById("subagent-back-label");

  S.railFilter = S.railFilter || "all";
  S.railCollapsed = S.railCollapsed === true;
  S.railOpenRounds = S.railOpenRounds || {};

  var FILTERS = ["all", "running", "done", "failed"];

  /**
   * SA4E-454 UI Polish follow-up — the root tab the rail is scoped to. Viewing
   * a subagent (`w1` of `root1`) still resolves to `root1`; switching to an
   * empty `Chat 2` resolves to `root2` (whose rail then hides — no subagent).
   */
  function activeRootTabId() {
    var active = S.getTab(S.activeTabId);
    if (!active) return null;
    return active.parentTabId || active.id;
  }

  /**
   * SA4E-454 UI Polish follow-up — ONLY the subagents of the ACTIVE root tab.
   * The old code returned every subagent of every root, so opening an empty
   * `Chat 2` still showed `★ /sm-agent` + all of Tab 1's workers.
   *
   * SA4E-454 dot 8.7.16 (user: "coordinator yêu cầu nhiều subagent nhưng
   * rail chỉ có 2 — tại sao?"): settled workers are ARCHIVED on cleanup
   * (`closeSpawnedWorker`), and the rail used to hide them — a 14-worker
   * review showed only the 4 still-open tabs. Archived tabs STAY VISIBLE now
   * with their settled status (done/failed/cancelled); the filter pills and
   * the (done/total) header keep the list readable.
   */
  function subagentTabs() {
    var rootId = activeRootTabId();
    if (!rootId) return [];
    var out = [];
    for (var i = 0; i < S.tabs.length; i++) {
      var t = S.tabs[i];
      if (t.parentTabId === rootId) out.push(t);
    }
    return out;
  }

  function coordinatorTab(subs) {
    var rootId = activeRootTabId();
    var p = rootId ? S.getTab(rootId) : null;
    if (!p && subs.length > 0) p = S.getTab(subs[0].parentTabId);
    if (p) return p;
    var active = S.getTab(S.activeTabId);
    if (active && !active.parentTabId) return active;
    return S.rootTabIds && S.rootTabIds().length ? S.getTab(S.rootTabIds()[0]) : null;
  }

  function roundKey(tab) {
    // SA4E-454 dot 8.7.16: only REAL verifiers get the Verifiers group — a
    // RECREATED doer (round 2, not a verifier) must stay in the Doers group
    // (the old `round === 2` check mislabelled wave-2 doers as Verifiers).
    if (tab.isVerifier) return 2;
    if (typeof tab.round === "number" && tab.round > 2) return tab.round;
    return 1;
  }

  function roundLabel(key) {
    if (key === 1) return "Round 1 · Doers";
    if (key === 2) return "Round 2 · Verifiers";
    return "Round " + key;
  }

  function statusOf(tab) {
    if (tab.subagentStatus) return tab.subagentStatus;
    if (tab.streaming || (S.tabRunning && S.tabRunning[tab.id])) return "running";
    return "pending";
  }

  function itemName(tab) {
    var base = tab.role || tab.name || "subagent";
    return String(base).substring(0, 24);
  }

  function itemMeta(tab) {
    var meta = S.fmtCompactTokens
      ? S.fmtCompactTokens(tab.tokenCount || 0, tab.maxTokens || 128000)
      : (tab.tokenCount || 0) + " / " + (tab.maxTokens || 128000);
    var tools = tab.toolCount || (tab.live && tab.live.toolCount) || 0;
    return meta + " · " + tools + " tools";
  }

  function passesFilter(tab) {
    if (S.railFilter === "all") return true;
    return statusOf(tab) === S.railFilter;
  }

  function buildItem(tab) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = "subagent-item status-" + statusOf(tab) +
      (tab.id === S.activeTabId ? " active" : "");
    el.setAttribute("data-tab-id", tab.id);
    var dot = document.createElement("span");
    dot.className = "subagent-dot";
    el.appendChild(dot);
    var name = document.createElement("span");
    name.className = "subagent-name";
    name.textContent = itemName(tab);
    el.appendChild(name);
    // SA4E-454 UI Polish: the assigned scope (one compact ellipsis line) when it
    // differs from the role name; the full role + scope + time live in `title`.
    var scope = tab.scopeLabel && tab.scopeLabel !== itemName(tab) ? String(tab.scopeLabel) : "";
    if (scope) {
      var sc = document.createElement("span");
      sc.className = "subagent-scope";
      sc.textContent = scope;
      sc.title = tab.scopeFull || scope; // the full role → scope string
      el.appendChild(sc);
    }
    var meta = document.createElement("span");
    meta.className = "subagent-meta";
    meta.textContent = itemMeta(tab);
    el.appendChild(meta);
    if ((tab.unread || 0) > 0 || (tab.peerUnread || 0) > 0) {
      var un = document.createElement("span");
      un.className = "subagent-unread";
      el.appendChild(un);
    }
    // SA4E-454 dot 8.7.8: a RUNNING subagent gets an inline Cancel button —
    // the toolbar Stop only cancels the ACTIVE tab, so a worker running in
    // another tab was not cancellable at all. A nested <button> is invalid
    // inside this <button> item, hence a span; the click must not switch tabs.
    if (statusOf(tab) === "running") {
      var stop = document.createElement("span");
      stop.className = "subagent-cancel";
      stop.setAttribute("role", "button");
      stop.title = "Cancel this subagent";
      stop.textContent = "⏹";
      stop.addEventListener("click", function (e) {
        e.stopPropagation();
        if (S.vscode) S.vscode.postMessage({ type: "chat:cancelStream", tabId: tab.id });
      });
      name.appendChild(stop);
    }
    el.title = itemName(tab) + (scope ? " · " + scope : "") +
      (tab.runTimestamp ? " · " + (S.fmtRunTime ? S.fmtRunTime(tab.runTimestamp) : "") : "");
    el.addEventListener("click", function () { S.switchToTab(tab.id); });
    return el;
  }

  /** The Round groups of ONE run (the open state is scoped per run + round). */
  function buildRoundGroups(runKey, tabs) {
    var groups = {};
    for (var i = 0; i < tabs.length; i++) {
      var rk = roundKey(tabs[i]);
      (groups[rk] = groups[rk] || []).push(tabs[i]);
    }
    var keys = Object.keys(groups).map(Number).sort(function (a, b) { return a - b; });
    var out = [];
    for (var k = 0; k < keys.length; k++) out.push(buildGroup(runKey, keys[k], groups[keys[k]]));
    return out;
  }

  function buildGroup(runKey, key, tabs) {
    var openKey = runKey + "::" + key; // each run keeps its OWN Round 1/2 state
    var g = document.createElement("div");
    g.className = "subagent-round";
    g.setAttribute("data-round", String(key));
    var head = document.createElement("button");
    head.type = "button";
    head.className = "subagent-round-head";
    var open = S.railOpenRounds[openKey] !== false;
    head.textContent = (open ? "▾ " : "▸ ") + roundLabel(key) + " (" + tabs.length + ")";
    head.addEventListener("click", function () {
      S.railOpenRounds[openKey] = !open;
      S.renderSubagentRail();
    });
    g.appendChild(head);
    var body = document.createElement("div");
    body.className = "subagent-round-body";
    body.style.display = open ? "" : "none";
    for (var i = 0; i < tabs.length; i++) body.appendChild(buildItem(tabs[i]));
    g.appendChild(body);
    return g;
  }

  function buildPills() {
    var bar = document.createElement("div");
    bar.className = "subagent-pills";
    for (var i = 0; i < FILTERS.length; i++) {
      (function (f) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "subagent-pill" + (S.railFilter === f ? " active" : "");
        b.setAttribute("data-filter", f);
        b.textContent = f.charAt(0).toUpperCase() + f.slice(1);
        b.addEventListener("click", function () { S.railFilter = f; S.renderSubagentRail(); });
        bar.appendChild(b);
      })(FILTERS[i]);
    }
    return bar;
  }

  function buildHeader(subs) {
    var done = 0;
    for (var i = 0; i < subs.length; i++) {
      var st = statusOf(subs[i]);
      if (st === "done" || st === "failed" || st === "cancelled") done++;
    }
    var head = document.createElement("div");
    head.className = "subagent-rail-head";
    var title = document.createElement("span");
    title.className = "subagent-rail-title";
    title.textContent = "Subagents (" + done + "/" + subs.length + ")";
    head.appendChild(title);
    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "subagent-rail-toggle";
    toggle.title = S.railCollapsed ? "Expand subagent rail" : "Collapse subagent rail";
    toggle.textContent = S.railCollapsed ? "›" : "‹";
    toggle.addEventListener("click", function () {
      S.railCollapsed = !S.railCollapsed;
      if (rail) rail.classList.toggle("collapsed", S.railCollapsed);
      S.renderSubagentRail(); // collapsed badge / expanded list swap
    });
    head.appendChild(toggle);
    return head;
  }

  function buildCoordinatorItem(coord) {
    if (!coord) return null;
    var el = document.createElement("button");
    el.type = "button";
    el.className = "subagent-item coordinator" + (coord.id === S.activeTabId ? " active" : "");
    el.setAttribute("data-tab-id", coord.id);
    var name = document.createElement("span");
    name.className = "subagent-name";
    name.textContent = "★ " + String(coord.name || "Coordinator").substring(0, 24);
    el.appendChild(name);
    var meta = document.createElement("span");
    meta.className = "subagent-meta";
    meta.textContent = S.fmtCompactTokens
      ? S.fmtCompactTokens(coord.tokenCount || 0, coord.maxTokens || 128000)
      : String(coord.tokenCount || 0);
    el.appendChild(meta);
    el.addEventListener("click", function () { S.switchToTab(coord.id); });
    return el;
  }

  S.renderSubagentRail = function () {
    if (!rail) return;
    var subs = subagentTabs();
    if (subs.length === 0) {
      rail.classList.add("hidden");
      rail.classList.remove("collapsed");
      rail.innerHTML = "";
      return;
    }
    rail.classList.remove("hidden");
    rail.classList.toggle("collapsed", S.railCollapsed);
    rail.innerHTML = "";
    rail.appendChild(buildHeader(subs));
    if (!S.railCollapsed) {
      var coord = coordinatorTab(subs);
      var coordEl = buildCoordinatorItem(coord);
      if (coordEl) rail.appendChild(coordEl);
      rail.appendChild(buildPills());
      // SA4E-454 UI Polish: group by CHAT TURN (run) first — newest run on top,
      // open by default — then by Round inside each run. A filtered-out run with
      // no matching item is hidden; a run WITH a match is auto-opened.
      var runs = S.computeRuns(subs);
      for (var ri = 0; ri < runs.length; ri++) {
        var run = runs[ri];
        var matching = [];
        for (var ti = 0; ti < run.tabs.length; ti++) {
          if (passesFilter(run.tabs[ti])) matching.push(run.tabs[ti]);
        }
        if (S.railFilter !== "all" && matching.length === 0) continue;
        var open = S.isRunOpen(run, ri, matching.length > 0);
        var roundEls = buildRoundGroups(run.runKey, matching);
        rail.appendChild(S.buildRunContainer(run, open, roundEls));
      }
    } else {
      var badge = document.createElement("span");
      badge.className = "subagent-collapsed-badge";
      badge.textContent = String(subs.length);
      rail.appendChild(badge);
    }
  };

  /** In-place refresh of ONE rail item (called on every context/stream event). */
  S.updateSubagentRailItem = function (tabId) {
    if (!rail) return;
    var tab = S.getTab(tabId);
    if (!tab) return;
    // SA4E-454 UI Polish follow-up — block cross-tab updates: while `root1` runs
    // subagents in the background, an event of `root1`'s worker must NOT re-arm
    // or mis-draw the rail of the active `Chat 2`. The data stays in S.tabs; when
    // the user returns to root1, switchToTab → renderSubagentRail redraws it.
    var activeRoot = activeRootTabId();
    var tabRoot = tab.parentTabId || tab.id;
    if (activeRoot && tabRoot !== activeRoot) return;
    if (rail.classList.contains("hidden")) { S.renderSubagentRail(); return; }
    // SA4E-454 dot 8.4: a ROOT (Coordinator) tab must NOT return early — its
    // ★ Coordinator gauge stayed at 0 while the coordinator filled the window
    // (dogfood 2026-12-16). Update .subagent-meta in place instead.
    if (!tab.parentTabId) {
      var coordEl = rail.querySelector('.subagent-item.coordinator[data-tab-id="' + tabId + '"]');
      if (!coordEl) { S.renderSubagentRail(); return; }
      coordEl.className = "subagent-item coordinator" +
        (tab.id === S.activeTabId ? " active" : "");
      var coordMeta = coordEl.querySelector(".subagent-meta");
      if (coordMeta) {
        coordMeta.textContent = S.fmtCompactTokens
          ? S.fmtCompactTokens(tab.tokenCount || 0, tab.maxTokens || 128000)
          : String(tab.tokenCount || 0);
      }
      return;
    }
    var el = rail.querySelector('.subagent-item[data-tab-id="' + tabId + '"]');
    if (!el) { S.renderSubagentRail(); return; }
    el.className = "subagent-item status-" + statusOf(tab) +
      (tab.id === S.activeTabId ? " active" : "");
    var name = el.querySelector(".subagent-name");
    if (name) name.textContent = itemName(tab);
    var meta = el.querySelector(".subagent-meta");
    if (meta) meta.textContent = itemMeta(tab);
    var un = el.querySelector(".subagent-unread");
    if ((tab.unread || 0) > 0 || (tab.peerUnread || 0) > 0) {
      if (!un) {
        un = document.createElement("span");
        un.className = "subagent-unread";
        el.appendChild(un);
      }
    } else if (un) {
      un.remove();
    }
    // SA4E-454 dot 8.7.8: keep the inline Cancel button in sync with the
    // status — it appears when the subagent starts RUNNING, disappears when
    // the subagent settles (done/failed/cancelled).
    var stop = el.querySelector(".subagent-cancel");
    if (statusOf(tab) === "running") {
      if (!stop) { S.renderSubagentRail(); return; }
    } else if (stop) {
      stop.remove();
    }
    var title = rail.querySelector(".subagent-rail-title");
    if (title) {
      var subs = subagentTabs();
      var done = 0;
      for (var i = 0; i < subs.length; i++) {
        var st = statusOf(subs[i]);
        if (st === "done" || st === "failed" || st === "cancelled") done++;
      }
      title.textContent = "Subagents (" + done + "/" + subs.length + ")";
    }
  };

  /** Back bar: visible only while a subagent tab is active. */
  S.updateSubagentBackBar = function (tab) {
    if (!backBar) return;
    var isSub = !!(tab && tab.parentTabId);
    backBar.classList.toggle("hidden", !isSub);
    if (isSub) {
      var parent = S.getTab(tab.parentTabId);
      if (backLabel) backLabel.textContent = parent ? (parent.name || "Coordinator") : "Coordinator";
    }
  };

  if (backBtn) {
    backBtn.addEventListener("click", function () {
      var tab = S.getTab(S.activeTabId);
      if (tab && tab.parentTabId) S.switchToTab(tab.parentTabId);
    });
  }
})();
