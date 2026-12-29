/**
 * Chat Panel — Right sidebar (SA4E-391, OpenCode style).
 * Context token usage, MCP server list, detail popups and toast helper.
 */
(function () {
  "use strict";
  var S = window.ChatState = window.ChatState || {};

  var sessionEl = document.getElementById("oc-sb-session");
  var ctxTokensEl = document.getElementById("oc-ctx-tokens");
  var ctxPctEl = document.getElementById("oc-ctx-pct");
  var mcpListEl = document.getElementById("oc-mcp-list");
  var sbContextEl = document.getElementById("oc-sb-context");
  var sbMcpEl = document.getElementById("oc-sb-mcp");
  var popupEl = document.getElementById("oc-sidebar-popup");
  var backdropEl = document.getElementById("oc-popup-backdrop");
  var popupTitleEl = document.getElementById("oc-popup-title");
  var popupContentEl = document.getElementById("oc-popup-content");
  var popupCloseBtn = document.getElementById("oc-popup-close"), toastTimer = null;

  function fmtNum(n) { return (n || 0).toLocaleString(); }

  function onEscKey(e) {
    if (e.key === "Escape" || e.keyCode === 27) closePopup();
  }

  function openPopup(titleHtml, contentHtml, mode) {
    popupEl = popupEl || document.getElementById("oc-sidebar-popup");
    backdropEl = backdropEl || document.getElementById("oc-popup-backdrop");
    popupTitleEl = popupTitleEl || document.getElementById("oc-popup-title");
    popupContentEl = popupContentEl || document.getElementById("oc-popup-content");
    popupCloseBtn = popupCloseBtn || document.getElementById("oc-popup-close");
    if (!popupEl || !backdropEl) return;
    if (popupTitleEl) popupTitleEl.innerHTML = titleHtml;
    if (popupContentEl) popupContentEl.innerHTML = contentHtml;
    popupEl.className = "oc-popup " + (mode === "context" ? "context-mode" : "mcp-mode");
    if (popupCloseBtn) popupCloseBtn.textContent = mode === "mcp" ? "esc" : "\u00d7";
    popupEl.classList.remove("hidden");
    backdropEl.classList.remove("hidden");
    document.addEventListener("keydown", onEscKey);
  }

  function closePopup() {
    popupEl = popupEl || document.getElementById("oc-sidebar-popup");
    backdropEl = backdropEl || document.getElementById("oc-popup-backdrop");
    if (!popupEl || !backdropEl) return;
    popupEl.classList.add("hidden");
    backdropEl.classList.add("hidden");
    document.removeEventListener("keydown", onEscKey);
  }

  S.showToast = function (msg, duration) {
    var toast = S.contextToast || document.getElementById("context-toast");
    var textEl = S.toastText || document.getElementById("toast-text");
    if (!toast) return;
    if (toastTimer) clearTimeout(toastTimer);
    if (textEl) textEl.innerHTML = msg;
    toast.classList.add("visible");
    toastTimer = setTimeout(function () {
      toast.classList.remove("visible");
      toastTimer = null;
    }, duration || 4000);
  };

  function buildContextPopupHtml(tokenCount, maxTokens, breakdown) {
    var pct = maxTokens > 0 ? Math.min(100, Math.round((tokenCount / maxTokens) * 100)) : 0;
    var mcp = (breakdown && (typeof breakdown.mcpTools === "number" ? breakdown.mcpTools : breakdown.tools)) || 0;
    var isMcpConnected = !S.currentMcpServers || S.currentMcpServers.length === 0 || S.currentMcpServers.some(function (s) {
      return (s.status || "connected").toLowerCase() === "connected";
    });
    if ((!breakdown || mcp === 0) && (pct > 0 || isMcpConnected)) {
      var est = maxTokens > 0 ? Math.round((1850 / maxTokens) * 100) : 11;
      mcp = (maxTokens > 0 && maxTokens <= 16384) ? Math.max(11, est) : Math.max(1, est);
    }
    var conv = (breakdown && typeof breakdown.conversation === "number") ? breakdown.conversation : Math.max(0, pct - mcp);
    var steer = (breakdown && typeof breakdown.steering === "number") ? breakdown.steering : 0;
    return '<div class="oc-ctx-row oc-ctx-head"><span class="oc-ctx-label">Context Usage</span><span class="oc-ctx-val">' + pct + '%</span></div>' +
      '<div class="oc-ctx-row"><span class="oc-ctx-label">Conversation</span><span class="oc-ctx-val">' + conv + '%</span></div>' +
      '<div class="oc-ctx-row"><span class="oc-ctx-label">MCP tools</span><span class="oc-ctx-val">' + mcp + '%</span></div>' +
      '<div class="oc-ctx-row"><span class="oc-ctx-label">Steering files</span><span class="oc-ctx-val">' + steer + '%</span></div>';
  }

  function resolveContextUsage() {
    var tab = (S.getTab && S.activeTabId) ? S.getTab(S.activeTabId) : null;
    if (tab && typeof tab.tokenCount === "number" && tab.maxTokens) {
      return { tokenCount: tab.tokenCount, maxTokens: tab.maxTokens, breakdown: tab.breakdown || null };
    }
    if (S.currentContextUsage) return S.currentContextUsage;
    var tokenCount = 0, maxTokens = 128000;
    if (ctxTokensEl && ctxTokensEl.textContent) {
      var m = ctxTokensEl.textContent.replace(/,/g, "").match(/(\d+)/);
      if (m) tokenCount = parseInt(m[1], 10);
    }
    if (ctxPctEl && ctxPctEl.textContent) {
      var p = ctxPctEl.textContent.match(/(\d+)%/);
      if (p && tokenCount > 0 && parseInt(p[1], 10) > 0) {
        maxTokens = Math.round((tokenCount * 100) / parseInt(p[1], 10));
      }
    }
    return { tokenCount: tokenCount, maxTokens: maxTokens, breakdown: null };
  }

  function onContextClick() {
    var usage = resolveContextUsage();
    var content = buildContextPopupHtml(usage.tokenCount, usage.maxTokens, usage.breakdown);
    openPopup("Context Details", content, "context");
  }

  function buildMcpPopupHtml(srv, name, allServers) {
    var list = (allServers && allServers.length) ? allServers :
      (S.currentMcpServers && S.currentMcpServers.length) ? S.currentMcpServers :
      [{ name: name || "code-intel", status: srv ? srv.status : "connected" }];
    var targetName = name || (srv && srv.name) || (list[0] && list[0].name) || "code-intel";
    var itemsHtml = list.map(function (s, idx) {
      var sName = s.name || "code-intel";
      var isSel = (sName === targetName) || (!targetName && idx === 0);
      var selClass = isSel ? " selected" : "";
      var isConn = (s.status || "connected").toLowerCase() === "connected";
      var statusText = isConn ? "Connected \u2713" : "Disconnected \u2717";
      return '<div class="oc-mcp-dialog-row' + selClass + '" data-name="' + S.escapeHtml(sName) + '">' +
        '<span class="oc-mcp-dialog-name">' + S.escapeHtml(sName) + '</span>' +
        '<span class="oc-mcp-dialog-status">' + statusText + '</span></div>';
    }).join("");

    return '<div class="oc-mcp-search-wrap">' +
      '<input type="text" id="oc-mcp-search-input" class="oc-mcp-search-input" placeholder="Search" autocomplete="off" />' +
      '</div>' +
      '<div class="oc-mcp-dialog-rows" id="oc-mcp-dialog-rows">' + itemsHtml + '</div>' +
      '<div class="oc-mcp-dialog-footer"><span>disconnect space</span></div>';
  }

  function bindMcpDialogEvents() {
    var searchInput = document.getElementById("oc-mcp-search-input");
    var rowsContainer = document.getElementById("oc-mcp-dialog-rows");
    if (searchInput && rowsContainer) {
      searchInput.addEventListener("input", function () {
        var q = searchInput.value.trim().toLowerCase();
        rowsContainer.querySelectorAll(".oc-mcp-dialog-row").forEach(function (r) {
          var n = (r.getAttribute("data-name") || "").toLowerCase();
          r.style.display = (!q || n.indexOf(q) !== -1) ? "flex" : "none";
        });
      });
    }
    if (rowsContainer) {
      rowsContainer.addEventListener("click", function (e) {
        var row = e.target.closest(".oc-mcp-dialog-row");
        if (!row) return;
        rowsContainer.querySelectorAll(".oc-mcp-dialog-row").forEach(function (r) { r.classList.remove("selected"); });
        row.classList.add("selected");
      });
    }
  }

  function bindMcpItemClicks(servers) {
    var items = mcpListEl.querySelectorAll(".oc-mcp-item");
    items.forEach(function (el) {
      el.addEventListener("click", function () {
        var name = el.getAttribute("data-mcp-name") || "";
        var srv = servers.find(function (s) { return s.name === name; });
        var content = buildMcpPopupHtml(srv, name, servers);
        openPopup("MCP servers", content, "mcp");
        bindMcpDialogEvents();
      });
    });
  }

  S.renderMcpServers = function (servers) {
    if (!mcpListEl) return;
    S.currentMcpServers = servers || [];
    if (!servers || servers.length === 0) {
      mcpListEl.innerHTML = '<div class="oc-sb-row">No MCP servers</div>';
      return;
    }
    mcpListEl.innerHTML = servers.map(function (s) {
      var st = (s.status || "unknown").toLowerCase();
      var label = st === "connected" ? "Connected" : st === "disconnected" ? "Disconnected" : "Unknown";
      return '<div class="oc-mcp-item" data-mcp-name="' + S.escapeHtml(s.name || "") + '">' +
        '<span class="oc-mcp-dot">\u2022</span><span class="oc-mcp-name">' +
        S.escapeHtml(s.name || "") + '</span><span class="oc-mcp-status ' + st + '">' +
        label + '</span></div>';
    }).join("");
    bindMcpItemClicks(servers);
  };

  S.updateSidebarContext = function (tokenCount, maxTokens, breakdown) {
    S.currentContextUsage = { tokenCount: tokenCount || 0, maxTokens: maxTokens || 128000, breakdown: breakdown || null };
    if (ctxTokensEl) ctxTokensEl.textContent = fmtNum(tokenCount) + " tokens";
    if (ctxPctEl && maxTokens > 0) {
      var pct = Math.min(100, Math.round((tokenCount / maxTokens) * 100));
      ctxPctEl.textContent = pct + "% used";
    }
    // SA4E-454 dot 8.1 Muc 2: when the Context Details popup is OPEN in
    // context-mode, re-render it live so the numbers never freeze while the
    // user watches the popup during a turn.
    if (popupEl && !popupEl.classList.contains("hidden") && popupEl.classList.contains("context-mode")) {
      var usage = resolveContextUsage();
      if (popupContentEl) {
        popupContentEl.innerHTML = buildContextPopupHtml(usage.tokenCount, usage.maxTokens, usage.breakdown);
      }
    }
  };

  S.updateSidebarTitle = function (name, tabId) {
    if (!sessionEl) return;
    if (!name) { sessionEl.textContent = ""; return; }
    var id = tabId && tabId !== "default" ? String(tabId) : "";
    var esc = S.escapeHtml ? S.escapeHtml(name) : name;
    // SA4E-454 dot 8.7.23: the tab LABEL and the tab ID go on TWO wrapping lines
    // (no ellipsis) — the right sidebar has room, so the full text is readable.
    sessionEl.innerHTML = '<span class="sb-tab-name">' + esc + "</span>" +
      (id ? '<span class="sb-tab-id" title="Click to copy tab id">#' + S.escapeHtml(id) + "</span>" : "");
    var idEl = sessionEl.querySelector(".sb-tab-id");
    if (idEl) idEl.addEventListener("click", function () {
      try { navigator.clipboard.writeText(id); } catch (e) { /* clipboard unavailable */ }
    });
  };

  S.updateSidebarServerStatus = function (status) {
    S.renderMcpServers([{ name: "code-intel", status: status }]);
  };

  /** SA4E-488: render per-tab Agentic RAG `PLAN` checklist + `ENOUGH?` meter. */
  S.tabLoopState = S.tabLoopState || {};
  S.updateLoopState = function (msg) {
    if (!msg) return;
    if (msg.tabId) S.tabLoopState[msg.tabId] = msg;
    if (msg.tabId && S.activeTabId && msg.tabId !== S.activeTabId) return;
    var statusEl = document.getElementById("oc-loop-status");
    var metaEl = document.getElementById("oc-loop-meta");
    var fillEl = document.getElementById("oc-loop-meter-fill");
    var checksEl = document.getElementById("oc-loop-checks");
    if (!statusEl) return;
    var checks = Array.isArray(msg.checks) ? msg.checks : [];
    var missing = Array.isArray(msg.missing) ? msg.missing : [];
    var secs = ((msg.elapsedMs || 0) / 1000).toFixed(1);
    var total = checks.length || (missing.length || 1);
    var doneCount = Math.max(0, total - missing.length);
    var pct = msg.done ? 100 : Math.max(0, Math.min(100, Math.round((doneCount / total) * 100)));
    statusEl.textContent = msg.done
      ? "Verified"
      : (msg.retry < msg.maxRetries ? "Adjust " + msg.retry + "/" + msg.maxRetries : "Stopped (" + msg.retry + "/" + msg.maxRetries + ")");
    var evtPart = (typeof msg.episodicEvents === "number" && msg.episodicEvents > 0) ? " · " + msg.episodicEvents + " evt" : "";
    if (metaEl) metaEl.textContent = "+" + secs + "s · " + (msg.sources || 0) + " src" + evtPart;
    if (fillEl) {
      fillEl.style.width = pct + "%";
      fillEl.style.background = msg.done ? "#4caf50" : (msg.retry < msg.maxRetries ? "#f59e0b" : "#ef4444");
    }
    if (checksEl) {
      var missingSet = {};
      missing.forEach(function (m) { missingSet[String(m).toLowerCase()] = true; });
      var rows = checks.map(function (c) {
        var isMiss = missingSet[String(c).toLowerCase()] === true;
        var mark = isMiss ? "\u25CB" : "\u2713";
        var esc = S.escapeHtml ? S.escapeHtml(c) : c;
        return '<div class="oc-sb-row" style="opacity:' + (isMiss ? "0.75" : "1") + ';">' + mark + " " + esc + "</div>";
      });
      checksEl.innerHTML = rows.join("");
    }
  };

  /** Sync the `Loop / Plan` sidebar widget when switching tabs. */
  S.refreshLoopState = function () {
    var st = (S.activeTabId && S.tabLoopState) ? S.tabLoopState[S.activeTabId] : null;
    if (st) { S.updateLoopState(st); return; }
    var statusEl = document.getElementById("oc-loop-status");
    var metaEl = document.getElementById("oc-loop-meta");
    var fillEl = document.getElementById("oc-loop-meter-fill");
    var checksEl = document.getElementById("oc-loop-checks");
    if (statusEl) statusEl.textContent = "Idle";
    if (metaEl) metaEl.textContent = "";
    if (fillEl) { fillEl.style.width = "0%"; fillEl.style.background = "#4caf50"; }
    if (checksEl) checksEl.innerHTML = "";
  };

  S.openSidebarPopup = openPopup;
  S.closeSidebarPopup = closePopup;

  function initSidebarEvents() {
    popupCloseBtn = popupCloseBtn || document.getElementById("oc-popup-close");
    backdropEl = backdropEl || document.getElementById("oc-popup-backdrop");
    sbContextEl = sbContextEl || document.getElementById("oc-sb-context");
    sbMcpEl = sbMcpEl || document.getElementById("oc-sb-mcp");
    if (popupCloseBtn) popupCloseBtn.addEventListener("click", closePopup);
    if (backdropEl) backdropEl.addEventListener("click", closePopup);
    if (sbContextEl) sbContextEl.addEventListener("click", onContextClick);
    if (sbMcpEl) {
      sbMcpEl.addEventListener("click", function (e) {
        if (e.target.closest(".oc-mcp-item")) return;
        var srvs = S.currentMcpServers || [{ name: "code-intel", status: "connected" }];
        var content = buildMcpPopupHtml(srvs[0], srvs[0] ? srvs[0].name : "code-intel", srvs);
        openPopup("MCP servers", content, "mcp");
        bindMcpDialogEvents();
      });
    }
    var dismiss = S.toastDismiss || document.getElementById("toast-dismiss");
    if (dismiss) {
      dismiss.addEventListener("click", function () {
        if (toastTimer) clearTimeout(toastTimer);
        var toast = S.contextToast || document.getElementById("context-toast");
        if (toast) toast.classList.remove("visible");
      });
    }
  }

  initSidebarEvents();
})();
