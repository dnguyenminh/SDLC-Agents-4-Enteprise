/**
 * Chat Panel — OpenCode-style flat renderer (SA4E-391).
 * Replaces the per-cycle/work-trace machinery with a simple, sequential block
 * model: every stream event appends ONE block to the active tab's transcript.
 * A turn is a flat list of blocks (user / thinking / tool / answer) — no nested
 * cycles, no trace containers. This is the single source of DOM rendering.
 *
 * Block entry shapes stored in tab.messages:
 *   { role:"user",      content }
 *   { role:"thinking",  text, durationMs }
 *   { role:"tool",      toolData:{ id,name,args,status,result,error,duration } }
 *   { role:"assistant", content, nodeId, durationMs }   (the answer)
 */
(function () {
  "use strict";
  var S = window.ChatState;
  var messagesEl = S.messagesEl;

  var AGENT_NAMES = {
    chat: "Pipeline Agent", pi: "Pipeline Agent", sm: "SM", ba: "BA",
    sa: "SA", ta: "TA", qa: "QA", dev: "DEV", devops: "DevOps",
  };

  /** Friendly node label ("pi:c3" -> "Pipeline Agent"). */
  S.nodeLabel = function (id) {
    var base = (id || "pi").toString().split(":")[0];
    return AGENT_NAMES[base] || base.toUpperCase();
  };

  /** Format a ms duration like OpenCode: "37ms" / "2.7s" / "1m 4s". */
  S.fmtDur = function (ms) {
    if (!ms || ms < 0) return "";
    if (ms < 1000) return Math.round(ms) + "ms";
    var s = ms / 1000;
    if (s < 60) return (s < 10 ? s.toFixed(1) : Math.round(s)) + "s";
    var m = Math.floor(s / 60);
    return m + "m " + Math.round(s - m * 60) + "s";
  };

  // === Block builders (pure DOM, no state) =================================

  /** User message — left-aligned, no pill (OpenCode style). */
  S.buildUserBlock = function (content, images) {
    var el = document.createElement("div");
    el.className = "oc-user";
    if (content) {
      var txt = document.createElement("div");
      txt.className = "oc-user-text";
      txt.textContent = content;
      el.appendChild(txt);
    }
    // SA4E-391 multimodal: render attached images as thumbnails in the bubble.
    if (images && images.length) {
      var wrap = document.createElement("div");
      wrap.className = "oc-user-images";
      for (var i = 0; i < images.length; i++) {
        var src = images[i] && (images[i].dataUrl || images[i].uri);
        if (!src) continue;
        var img = document.createElement("img");
        img.className = "oc-user-img";
        img.src = src;
        img.alt = (images[i].name || "image");
        img.title = (images[i].name || "image");
        wrap.appendChild(img);
      }
      el.appendChild(wrap);
    }
    return el;
  };

  /**
   * Normalize thinking text before display: models emit lots of blank lines
   * and trailing whitespace while reasoning, which — with `white-space:
   * pre-wrap` — rendered as huge empty gaps. Collapse 3+ consecutive newlines
   * to a single blank line and trim the ends.
   */
  S.normalizeThinking = function (text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")      // strip trailing spaces per line
      .replace(/\n{3,}/g, "\n\n")      // collapse runs of blank lines
      .trim();
  };

  /**
   * Normalize assistant answer text before display (UI presentation only):
   * local LLMs (e.g. Qwen-VL) often emit runs of lone dots/colons and blank lines
   * while streaming. Strip lone dot/colon lines and collapse 3+ consecutive newlines.
   * Note: The underlying data model (tab.messages) and conversation export retain
   * 100% raw data for debugging.
   */
  S.normalizeAnswer = function (text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/(?:\n\s*[\.:]\s*)+(?=\n|$)/g, "\n")
      .replace(/^(?:\s*[\.:]\s*(?:\n|$))+/, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };

  /** Render thinking body content as markdown (falls back to escaped text). */
  S.renderThinkingBody = function (bodyEl, text) {
    var clean = S.normalizeThinking(text);
    bodyEl.innerHTML = (window.MarkdownRenderer && clean)
      ? MarkdownRenderer.render(clean)
      : S.escapeHtml(clean);
  };

  /** Thinking block — "Thought: Xs" header + grey markdown body, collapsible. */
  S.buildThinkingBlock = function (text, durationMs, stopReason) {
    var el = document.createElement("div");
    el.className = "oc-think";
    var head = document.createElement("div");
    head.className = "oc-think-head";
    head.textContent = "Thought" + (durationMs ? ": " + S.fmtDur(durationMs) : "");
    // CHAT-LOOP-CONT: show stopReason badge (e.g., "length" = output token limit).
    if (stopReason === "length") {
      var badge = document.createElement("span");
      badge.className = "oc-think-stop-badge";
      badge.textContent = "Output limit reached";
      badge.title = "The model hit the output token limit. Auto-continuation was attempted.";
      head.appendChild(badge);
    }
    // Collapsible chevron (like tool calls)
    var chevron = document.createElement("span");
    chevron.className = "oc-think-chevron";
    chevron.textContent = "▾";
    head.appendChild(chevron);
    head.addEventListener("click", function () {
      var isCollapsed = el.classList.toggle("oc-think-collapsed");
      chevron.textContent = isCollapsed ? "▸" : "▾";
    });
    var body = document.createElement("div");
    body.className = "oc-think-body";
    S.renderThinkingBody(body, text);
    el.appendChild(head);
    el.appendChild(body);
    return el;
  };

  /** Answer block — full markdown (tables, headings, code, emphasis). */
  S.buildAnswerBlock = function (content, nodeId) {
    var el = document.createElement("div");
    el.className = "oc-answer";
    el.setAttribute("data-node", nodeId || "pi");
    var clean = S.normalizeAnswer ? S.normalizeAnswer(content) : (content || "");
    el.innerHTML = (window.MarkdownRenderer && clean)
      ? MarkdownRenderer.render(clean)
      : S.escapeHtml(clean);
    if (S.addCodeActions) { try { S.addCodeActions(el); } catch (e) {} }
    return el;
  };

  // === Transcript append (live) ===========================================

  /** Append a block entry to a tab's model and (if active) render it. */
  S.appendBlock = function (tabId, entry) {
    var tab = S.getTab(tabId || S.activeTabId);
    if (!tab) return null;
    if (!tab.messages) tab.messages = [];
    tab.messages.push(entry);
    if ((tabId || S.activeTabId) === S.activeTabId) {
      S.showMessages();
      S.renderEntry(entry);
      S.scrollIfAtBottom();
    }
    S.saveStateToDisk();
    return entry;
  };

  /** Render a single entry as a DOM block and append to the transcript. */
  S.renderEntry = function (entry) {
    var el = null;
    if (entry.role === "user") {
      el = S.buildUserBlock(entry.content, entry.images);
    } else if (entry.role === "thinking") {
      el = S.buildThinkingBlock(entry.text, entry.durationMs);
    } else if (entry.role === "assistant") {
      el = S.buildAnswerBlock(entry.content, entry.nodeId);
      if (entry.durationMs || entry.toolCount != null) {
        el.appendChild(S.buildTurnMeta(entry));
      }
    } else if (entry.role === "tool" && entry.toolData) {
      // SA4E-391 Bug 2: a LIVE tool block (appended while the call runs) must
      // keep its "running" status; only a REPLAYED block (restored transcript
      // / tab switch) downgrades "running" to "interrupted".
      el = S.buildToolBlock(entry.toolData, !entry.live);
    } else if (entry.role === "agent-link") {
      // SA4E-445: opencode-style tab nav link. Click → switch to the linked tab.
      el = document.createElement("button");
      el.className = "oc-agent-link " + (entry.direction === "parent" ? "back" : "spawn");
      el.textContent = entry.label || (entry.direction === "parent" ? "← parent" : "⚡ subagent →");
      el.setAttribute("type", "button");
      el.addEventListener("click", function () {
        // SA4E-445: openTab restores a soft-closed (archived) tab + its history.
        if (entry.agentTabId) S.openTab(entry.agentTabId);
      });
    } else if (entry.role === "error") {
      el = document.createElement("div");
      el.className = "oc-error";
      el.innerHTML = (window.MarkdownRenderer)
        ? MarkdownRenderer.render("**Error:** " + (entry.content || ""))
        : S.escapeHtml("Error: " + (entry.content || ""));
      // SA4E-454 1D-3: a retryable error renders the "Thử lại / Continue"
      // button — clicking it resends the LAST user prompt for real.
      if (entry.retryable) {
        var retryBtn = document.createElement("button");
        retryBtn.className = "oc-error-retry";
        retryBtn.type = "button";
        retryBtn.textContent = "Thử lại / Continue";
        retryBtn.title = "Gửi lại prompt cuối cùng";
        retryBtn.addEventListener("click", function () {
          if (S.retryLastPrompt) S.retryLastPrompt();
        });
        el.appendChild(retryBtn);
      }
    } else if (entry.role === "peer-inbound") {
      // SA4E-369/391: the receiving tab shows a tinted banner that a peer tab
      // delegated a task here (structural text, never markdown).
      el = document.createElement("div");
      el.className = "oc-peer-inbound";
      el.textContent = entry.content || "";
    } else if (entry.role === "peer-task") {
      // SA4E-445: the FULL task prompt a peer delegated to this tab (top of transcript).
      el = document.createElement("div");
      el.className = "oc-peer-task";
      var taskHead = document.createElement("div");
      taskHead.className = "oc-peer-task-head";
      taskHead.textContent = "\ud83d\udccb Task";
      var taskBody = document.createElement("div");
      taskBody.className = "oc-peer-task-body";
      var taskClean = S.normalizeAnswer ? S.normalizeAnswer(entry.content) : (entry.content || "");
      taskBody.innerHTML = (window.MarkdownRenderer && taskClean)
        ? MarkdownRenderer.render(taskClean)
        : S.escapeHtml(taskClean);
      if (S.addCodeActions) { try { S.addCodeActions(taskBody); } catch (e) {} }
      el.appendChild(taskHead);
      el.appendChild(taskBody);
    } else if (entry.role === "peer-reply") {
      // The receiving tab's auto-run reply to the delegating peer (markdown).
      el = document.createElement("div");
      el.className = "oc-peer-reply";
      var head = document.createElement("div");
      head.className = "oc-peer-reply-head";
      head.textContent = "↩ Reply sent to peer";
      // SA4E-445 Z5: the reply badge (the claim-check id of the stored reply).
      if (entry.replyKbId !== null && entry.replyKbId !== undefined) {
        var replyBadge = document.createElement("span");
        replyBadge.className = "oc-peer-badge";
        replyBadge.textContent = "reply:#" + entry.replyKbId;
        head.appendChild(replyBadge);
      }
      var body = document.createElement("div");
      body.className = "oc-peer-reply-body";
      var replyClean = S.normalizeAnswer ? S.normalizeAnswer(entry.content) : (entry.content || "");
      body.innerHTML = (window.MarkdownRenderer && replyClean)
        ? MarkdownRenderer.render(replyClean)
        : S.escapeHtml(replyClean);
      if (S.addCodeActions) { try { S.addCodeActions(body); } catch (e) {} }
      el.appendChild(head);
      el.appendChild(body);
    } else if (entry.role === "peer-reply-hydrated") {
      // SA4E-445 Z5: the FULL inbound reply of ONE sub-agent (the user always
      // sees the whole report) + a 1-click jump to the child tab.
      el = document.createElement("details");
      el.className = "oc-peer-reply-card";
      var sum = document.createElement("summary");
      sum.className = "oc-peer-reply-card-head";
      sum.textContent = "⛁ " + (entry.workerRole || "worker") +
        (entry.scope ? " — " + entry.scope : "") + " (r" + (entry.round || 1) + ")";
      var badges = document.createElement("span");
      badges.className = "oc-peer-badges";
      if (entry.taskKbId !== null && entry.taskKbId !== undefined) {
        var taskBadge = document.createElement("span");
        taskBadge.className = "oc-peer-badge";
        taskBadge.textContent = "task:#" + entry.taskKbId;
        badges.appendChild(taskBadge);
      }
      if (entry.replyKbId !== null && entry.replyKbId !== undefined) {
        var idBadge = document.createElement("span");
        idBadge.className = "oc-peer-badge";
        idBadge.textContent = "reply:#" + entry.replyKbId;
        badges.appendChild(idBadge);
      }
      if (entry.verifiedCount) {
        var verBadge = document.createElement("span");
        verBadge.className = "oc-peer-badge";
        verBadge.textContent = "verified:" + entry.verifiedCount;
        badges.appendChild(verBadge);
      }
      sum.appendChild(badges);
      el.appendChild(sum);
      var cardBody = document.createElement("div");
      cardBody.className = "oc-peer-reply-card-body";
      var cardClean = S.normalizeAnswer ? S.normalizeAnswer(entry.content) : (entry.content || "");
      cardBody.innerHTML = (window.MarkdownRenderer && cardClean)
        ? MarkdownRenderer.render(cardClean)
        : S.escapeHtml(cardClean);
      if (S.addCodeActions) { try { S.addCodeActions(cardBody); } catch (e) {} }
      el.appendChild(cardBody);
      var openBtn = document.createElement("button");
      openBtn.className = "oc-peer-open-tab";
      openBtn.type = "button";
      openBtn.textContent = "→ Mở tab con";
      openBtn.addEventListener("click", function () {
        if (entry.workerTabId && S.switchToTab) S.switchToTab(entry.workerTabId);
      });
      el.appendChild(openBtn);
    } else if (entry.role === "peer-activity") {
      // SA4E-445: the live sub-agent activity block — rendered directly BELOW
      // the spawn tool call it belongs to (the entry sits after it in the
      // model, so the replay order is right).
      if (S.buildPeerActivityBlock) el = S.buildPeerActivityBlock(entry);
    }
    if (el) { messagesEl.appendChild(el); entry._el = el; }
    return el;
  };

  /** Turn footer metrics: "Pipeline Agent · 14.7s · 2 tools". */
  S.buildTurnMeta = function (entry) {
    var meta = document.createElement("div");
    meta.className = "oc-turn-meta";
    var parts = [S.nodeLabel(entry.nodeId)];
    if (entry.durationMs) parts.push(S.fmtDur(entry.durationMs));
    if (entry.toolCount) parts.push(entry.toolCount + (entry.toolCount === 1 ? " tool" : " tools"));
    meta.textContent = parts.join(" · ");
    return meta;
  };

  /** Scroll to bottom only when the user is already near the bottom. */
  S.scrollIfAtBottom = function () {
    var gap = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
    if (gap < 80) { S.scrollToBottom(); if (S.showJumpPill) S.showJumpPill(false); }
    else if (S.showJumpPill) { S.showJumpPill(true); }
  };

  /** Full replay of a tab's transcript (tab switch / restore). */
  S.renderChatHistory = function (messages) {
    messagesEl.innerHTML = "";
    if (!messages || messages.length === 0) return;
    S.showMessages();
    for (var i = 0; i < messages.length; i++) { S.renderEntry(messages[i]); }
    S.scrollToBottom();
  };
})();
