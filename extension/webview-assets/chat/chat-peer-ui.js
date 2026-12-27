/**
 * Chat Panel — Peer Inbound UI (SA4E-369 AC4)
 * Receiving-tab visibility for peer exchanges:
 *  - chat:peerInbound      → tab badge increment + "[Peer inbound] from …"
 *                            tinted prefix row (with task preview) in the
 *                            receiving tab's transcript
 *  - chat:peerTurnSettled  → the auto-run turn's reply (or curated failure)
 *                            appended below the prefix row
 * Badge clears when the user focuses the tab (switchToTab).
 * Messages persist in the tab state (saveStateToDisk) — replay + export safe.
 */
(function () {
  "use strict";
  var S = window.ChatState;

  /**
   * SA4E-391: append a peer row through the FLAT renderer (appendBlock) so it
   * (a) pushes to tab.messages AND renders when the tab is active, (b) replays
   * correctly on tab switch/restore, and (c) is export-safe. The old
   * appendMessage/.message API was removed in the OpenCode rewrite, which is
   * why the receiving tab showed NOTHING when it helped a peer.
   */

  /** chat:peerInbound — badge + inbound banner block on the receiving tab. */
  S.handlePeerInbound = function (msg) {
    var tab = S.getTab(msg.tabId);
    if (!tab) return;
    // AC4 §5.2: badge increments once per inbound task; clears on focus.
    tab.peerUnread = (tab.peerUnread || 0) + 1;
    // AC4 §5.3: inbound banner + preview, persisted with the tab transcript.
    var prefix =
      "\u2193 Task from " + (msg.fromAgentName || ("tab \u2026" + String(msg.fromTabId || "").slice(0, 8)));
    // SA4E-445 Z5: the claim-check pointer of the persisted brief — the badge
    // makes the task traceable in the KB (two-way traceability).
    if (msg.taskKbId !== null && msg.taskKbId !== undefined) prefix += "  ·  task:#" + msg.taskKbId;
    // SA4E-454 dot 8.1 Muc 3: an inbound task means the subagent is RUNNING.
    tab.subagentStatus = "running";
    if (S.updateSubagentRailItem) S.updateSubagentRailItem(msg.tabId);
    S.appendBlock(msg.tabId, { role: "peer-inbound", content: prefix, peerTaskId: msg.taskId, taskKbId: msg.taskKbId, timestamp: new Date().toISOString() });
    // SA4E-445: show the FULL task prompt at the top of the sub-agent transcript
    // so the agent (and the user) can see exactly what it must do.
    if (msg.message) {
      S.appendBlock(msg.tabId, { role: "peer-task", content: msg.message, peerTaskId: msg.taskId, timestamp: new Date().toISOString() });
    }
    S.renderTabBar(); // badge dot
  };

  /** chat:peerTurnSettled — reply (or curated failure) block on the receiving tab. */
  S.handlePeerTurnSettled = function (msg) {
    var tab = S.getTab(msg.tabId);
    if (!tab) return;
    // SA4E-445: a worker turn never emits chat:streamComplete, but its live
    // tool blocks set tab.streaming while the tab is in the background — clear
    // it here so the tab pill does not show "streaming" forever after settle.
    tab.streaming = false;
    // SA4E-454 dot 8.1 Muc 3: settled → done / failed / cancelled on the rail.
    tab.subagentStatus = msg.cancelled ? "cancelled" : (msg.ok ? "done" : "failed");
    if (S.updateSubagentRailItem) S.updateSubagentRailItem(msg.tabId);
    // SA4E-445 UI: clear the per-tab running state too, else the working bar
    // (and the tab's running badge) stay stuck after the worker settles/crashes.
    if (S.tabRunning) S.tabRunning[msg.tabId] = false;
    if (S.refreshWorkingBar) S.refreshWorkingBar();
    // A4: close the live thinking block so a following peer task opens a fresh one.
    if (S.flushLiveBlocks) S.flushLiveBlocks(msg.tabId);
    var text;
    if (msg.ok) {
      text = msg.text && String(msg.text).trim() ? msg.text : "(peer turn finished with no output)";
    } else {
      text = "[Peer task failed \u2014 " + (msg.error ? msg.error.code + ": " + msg.error.message : "unknown error") + "]";
    }
    S.appendBlock(msg.tabId, {
      role: "peer-reply", content: text, peerTaskId: msg.taskId,
      replyKbId: msg.replyKbId, parentTabId: msg.parentTabId,
      timestamp: new Date().toISOString(),
    });
    if (S.renderTabBar) S.renderTabBar();
  };

  /** Badge dot on the tab pill (renderTabBar in chat-tabs.js calls this). */
  S.renderTabPeerBadge = function (tab, el) {
    if (!tab.peerUnread || tab.peerUnread <= 0) return;
    var b = document.createElement("span");
    b.className = "tab-peer-badge";
    b.textContent = tab.peerUnread > 9 ? "9+" : String(tab.peerUnread);
    b.title = "Inbound from a peer tab (SA4E-369)";
    el.appendChild(b);
  };
})();
