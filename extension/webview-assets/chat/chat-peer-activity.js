/**
 * Chat Panel — Live Sub-agent Activity (SA4E-445)
 * The parent must see WHICH action types its sub-agents perform and HOW MANY
 * in total, rendered directly BELOW the spawn tool call (`peer_spawn_tab` /
 * `peer_spawn_parallel`) and updated LIVE on every tool-activity event.
 *
 * The block is a FIRST-CLASS transcript entry (`role: "peer-activity"`), so it
 * survives a tab switch / replay (`S.renderChatHistory`) and the export. It
 * NEVER touches the tool block, the tool result or the model's content.
 */
(function () {
  "use strict";
  var S = window.ChatState;
  var messagesEl = S.messagesEl;

  /** The last payload per spawn tool-call id (the tool block may not exist yet). */
  var pending = {};

  /** Escape a value for safe interpolation (never raw model/tool data). */
  function esc(value) {
    var text = value === null || value === undefined ? "" : String(value);
    return S.escapeHtml ? S.escapeHtml(text) : text;
  }

  /** Create an element with a class and an optional text (never raw HTML). */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** Build the head line of the activity block. */
  function buildHead(total) {
    var node = el("div", "oc-peer-activity-head");
    node.innerHTML = "⚙ Sub-agent activity — " + esc(total) + (total === 1 ? " action" : " actions");
    return node;
  }

  /** Build the action chips of ONE agent (the explicit empty state included). */
  function buildChips(agent) {
    var wrap = el("span", "oc-peer-activity-chips");
    var actions = agent.actions || [];
    if (actions.length === 0) {
      wrap.appendChild(el("span", "oc-peer-activity-empty", "no actions yet"));
      return wrap;
    }
    for (var i = 0; i < actions.length; i++) {
      wrap.appendChild(el("span", "oc-peer-activity-chip", actions[i].name + " ×" + actions[i].count));
    }
    return wrap;
  }

  /** Build the row of ONE agent (role + title + chips + its own total + open tab button). */
  function buildAgentRow(agent) {
    var row = el("div", "oc-peer-activity-agent");
    // SA4E-445 Z5: the agent name is a LINK — one click jumps to the child tab.
    var name = el("button", "oc-peer-activity-role oc-peer-activity-link", agent.role || "(unknown role)");
    name.setAttribute("type", "button");
    name.title = "Open the sub-agent tab";
    name.addEventListener("click", function () {
      if (agent.tabId && S.switchToTab) S.switchToTab(agent.tabId);
    });
    row.appendChild(name);
    if (agent.title) row.appendChild(el("span", "oc-peer-activity-title", "— " + agent.title));
    row.appendChild(buildChips(agent));
    var total = agent.total || 0;
    row.appendChild(el("span", "oc-peer-activity-agent-total", total + (total === 1 ? " action" : " actions")));
    // SA4E-445: add explicit "→ Mở tab con" button when tabId exists.
    if (agent.tabId) {
      var openBtn = el("button", "oc-peer-open-tab", "\u2192 M\u1edf tab con");
      openBtn.setAttribute("type", "button");
      openBtn.title = "Open sub-agent tab";
      // Disable if tab no longer exists in state (will show empty screen)
      var targetTab = S.getTab ? S.getTab(agent.tabId) : null;
      if (!targetTab) {
        openBtn.disabled = true;
        openBtn.title = "Tab not found (may have been closed)";
        openBtn.textContent = "\u2192 Tab con (kh\u00f4ng t\u1ed3n t\u1ea1i)";
      }
      openBtn.addEventListener("click", function (e) {
        e.stopPropagation(); // don't trigger the row link
        if (targetTab && S.switchToTab) S.switchToTab(agent.tabId);
      });
      row.appendChild(openBtn);
    }
    return row;
  }

  /** Fill an activity element with the current snapshot (IN PLACE). */
  function fillActivity(node, entry) {
    while (node.firstChild) node.removeChild(node.firstChild);
    var agents = entry.agents || [];
    var total = entry.total || 0;
    node.appendChild(buildHead(total));
    for (var i = 0; i < agents.length; i++) node.appendChild(buildAgentRow(agents[i]));
    node.appendChild(el("div", "oc-peer-activity-total",
      "Aggregate: " + total + " action" + (total === 1 ? "" : "s") +
      " across " + agents.length + " sub-agent" + (agents.length === 1 ? "" : "s")));
  }

  /** The plain-text summary of the activity (used by the conversation export). */
  function summaryText(entry) {
    var agents = entry.agents || [];
    var lines = ["Sub-agent activity — " + (entry.total || 0) + " actions"];
    for (var i = 0; i < agents.length; i++) {
      var agent = agents[i];
      var chips = [];
      var actions = agent.actions || [];
      for (var j = 0; j < actions.length; j++) chips.push(actions[j].name + " ×" + actions[j].count);
      var label = (agent.role || "unknown") + (agent.title ? " — " + agent.title : "");
      lines.push(label + ": " + (chips.length ? chips.join(", ") : "no actions yet") + " (" + (agent.total || 0) + ")");
    }
    return lines.join("\n");
  }

  /** Find the spawn tool entry of a tab (the anchor of the activity block). */
  function findToolEntry(tab, toolCallId) {
    var msgs = tab.messages || [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (m && m.role === "tool" && m.toolData && m.toolData.id === toolCallId) {
        return { entry: m, index: i };
      }
    }
    return null;
  }

  /** Find the activity entry of ONE spawn in a tab's model. */
  function findActivityEntry(tab, toolCallId) {
    var msgs = tab.messages || [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (m && m.role === "peer-activity" && m.anchorToolId === toolCallId) return m;
    }
    return null;
  }

  /** Build the activity block element (the DOM of ONE transcript entry). */
  S.buildPeerActivityBlock = function (entry) {
    var node = el("div", "oc-peer-activity");
    fillActivity(node, entry);
    return node;
  };

  /** Render (or refresh IN PLACE) the block right below the spawn tool block. */
  function renderActivity(toolEntry, entry) {
    if (!messagesEl) return;
    var toolEl = toolEntry && toolEntry._el;
    if (!toolEl || !toolEl.parentNode) return; // the tab is off screen — the model is enough
    if (!entry._el || !entry._el.parentNode) {
      entry._el = S.buildPeerActivityBlock(entry);
      toolEl.parentNode.insertBefore(entry._el, toolEl.nextSibling);
      return;
    }
    fillActivity(entry._el, entry); // SAME element, SAME position
  }

  /** Apply ONE activity payload to the tab model + the DOM. */
  function applyActivity(tab, found, msg) {
    var entry = findActivityEntry(tab, msg.spawnToolCallId);
    if (!entry) {
      entry = {
        role: "peer-activity", anchorToolId: msg.spawnToolCallId,
        spawnToolCallId: msg.spawnToolCallId, agents: msg.agents || [],
        total: msg.total || 0, timestamp: new Date().toISOString(),
      };
      // The entry sits IMMEDIATELY AFTER the spawn tool entry (replay order).
      tab.messages.splice(found.index + 1, 0, entry);
    } else {
      entry.agents = msg.agents || [];
      entry.total = msg.total || 0;
    }
    entry.content = summaryText(entry);
    renderActivity(found.entry, entry);
    S.saveStateToDisk();
  }

  /** chat:peerActivity — update the live sub-agent activity block of ONE spawn. */
  S.handlePeerActivity = function (msg) {
    if (!msg || !msg.spawnToolCallId) return;
    var tab = S.getTab(msg.tabId);
    if (!tab) return;
    var found = findToolEntry(tab, msg.spawnToolCallId);
    if (!found) {
      // The spawn tool block is not in the model yet — buffer the payload so
      // the first update can never be lost (the tool block arrives later).
      pending[msg.spawnToolCallId] = msg;
      return;
    }
    applyActivity(tab, found, msg);
  };

  /**
   * Find the activity entry that owns ONE worker tab (the newest match wins).
   * SA4E-445 Z5: the hydrated reply card is placed right below THAT block —
   * the 1-1 worker tab id is the only reliable correlation key.
   */
  function findActivityEntryForWorker(tab, workerTabId) {
    var msgs = tab.messages || [];
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (!m || m.role !== "peer-activity" || !m.agents) continue;
      for (var j = 0; j < m.agents.length; j++) {
        if (m.agents[j] && m.agents[j].tabId === workerTabId) return m;
      }
    }
    return null;
  }

  /** Build the hydrated-reply transcript entry of ONE sub-agent reply. */
  function hydratedEntry(msg) {
    return {
      role: "peer-reply-hydrated",
      content: msg.text || "",
      workerTabId: msg.workerTabId,
      workerRole: msg.role,
      scope: msg.scope,
      round: msg.round,
      status: msg.status,
      taskKbId: msg.taskKbId,
      replyKbId: msg.replyKbId,
      verifiedCount: msg.verifiedCount,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * SA4E-454 dot 8.7.12 — auto-resume helpers.
   *
   * Live evidence (session `d1f5e6c7`): the coordinator's turn FAILED with
   * "Request timed out." (18:30) while its workers kept running — their full
   * replies landed later (18:48 → 19:19) and the tab just FROZE: nobody
   * synthesized the findings the user had already waited 50 minutes for.
   *
   * The fix: when a worker's full reply lands in a coordinator whose latest
   * REAL transcript entry is that error (only agent-link / hydrated-reply
   * cards came after it — no live turn), resend the last user prompt so the
   * synthesis continues. Bounded at 3 resumes per tab; only the ACTIVE tab
   * (the send path is tab-scoped); already-resumed errors never repeat.
   */

  /** The timestamp of the error entry a resume would continue, else ''. */
  function findResumableErrorTs(tab) {
    var msgs = tab.messages || [];
    var skipped = { "agent-link": true, "peer-reply-hydrated": true };
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (!m || skipped[m.role]) continue;
      if (m.role !== "error") return "";
      return m.timestamp || "";
    }
    return "";
  }

  /** The newest user prompt of the tab (the transcript is the source of truth). */
  function lastUserTextOf(tab) {
    var msgs = tab.messages || [];
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (m && m.role === "user" && typeof m.content === "string" && m.content.trim()) return m.content;
    }
    return "";
  }

  function maybeAutoResume(tab) {
    if (tab.id !== S.activeTabId) return; // the send path is tab-scoped
    var errTs = findResumableErrorTs(tab);
    if (!errTs || tab.autoResumeAfterError === errTs) return;
    if ((tab.autoResumeCount || 0) >= 3) return;
    var lastUser = lastUserTextOf(tab);
    if (!lastUser.trim() || !S.setInputText || !S.sendMessage) return;
    tab.autoResumeAfterError = errTs;
    tab.autoResumeCount = (tab.autoResumeCount || 0) + 1;
    S.appendBlock(tab.id, {
      role: "assistant",
      content: "⏳ Coordinator đã dừng giữa chừng (timeout / rate limit) nhưng workers đã trả kết quả về — tự động tiếp tục (lần " +
        tab.autoResumeCount + "/3)…",
    });
    S.setInputText(lastUser);
    S.sendMessage();
  }

  /** chat:peerReplyHydrated — the FULL reply of ONE sub-agent, below its block. */
  S.handlePeerReplyHydrated = function (msg) {
    if (!msg || !msg.parentTabId) return;
    var tab = S.getTab(msg.parentTabId);
    if (!tab) return;
    var entry = hydratedEntry(msg);
    var activity = findActivityEntryForWorker(tab, msg.workerTabId);
    if (activity) {
      // Place the card IMMEDIATELY after the activity block of that worker.
      var msgs = tab.messages || [];
      var at = msgs.indexOf(activity);
      if (at >= 0) {
        msgs.splice(at + 1, 0, entry);
        if (tab.id === S.activeTabId) {
          S.showMessages();
          S.renderEntry(entry);
          S.scrollIfAtBottom();
        }
        S.saveStateToDisk();
        try { maybeAutoResume(tab); } catch (e) { /* never break the renderer */ }
        return;
      }
    }
    S.appendBlock(msg.parentTabId, entry);
    try { maybeAutoResume(tab); } catch (e) { /* never break the renderer */ }
  };

  /** Apply the buffered payload as soon as the spawn tool block appears. */
  function flushPending(entry) {
    if (!entry || entry.role !== "tool" || !entry.toolData || !entry.toolData.id) return;
    var payload = pending[entry.toolData.id];
    if (!payload) return;
    delete pending[entry.toolData.id];
    S.handlePeerActivity(payload);
  }

  // The spawn tool block may arrive AFTER the first activity payload — flush
  // the buffer as soon as the tool block lands in the tab model.
  if (typeof S.appendBlock === "function") {
    var originalAppendBlock = S.appendBlock;
    S.appendBlock = function (tabId, entry) {
      var result = originalAppendBlock.apply(this, arguments);
      try { flushPending(entry); } catch (e) { /* never break the renderer */ }
      return result;
    };
  }
})();
