/**
 * ChatHtmlBuilder — generates the HTML for the chat panel webview.
 * Extracted from ChatPanelProvider to keep the provider under 200 lines.
 */

import * as vscode from "vscode";
import { getNonce } from "../mcp-server-manager";

export class ChatHtmlBuilder {
  /**
   * Webview script load order — plain browser JS (no bundler), every file
   * attaches to globals, so the order IS the dependency graph:
   *  1. markdown-highlight.js  — token rules + highlighter (window.MarkdownHighlight)
   *  2. markdown-blocks.js     — block/inline rules (window.MarkdownBlocks)
   *  3. markdown-renderer.js   — MarkdownRenderer facade (global MarkdownRenderer)
   *  4. graph-viz.js           — pipeline graph widget (window.PipelineGraphViz)
   *  5. export-ui.js           — export menu + copy buttons (window.ChatExportUI)
   *  6. chat-core.js           — vscode API + window.ChatState namespace (MUST be first chat script)
   *  7..31 chat-* modules      — feature slices registering onto window.ChatState
   *                            (chat-thinking.js MUST precede chat-cycle.js/chat-stream.js —
   *                             they call S.ensureThinking/settleThinking/collapseThinking
   *                             at runtime; chat-peer-ui.js defines the chat:peerInbound /
   *                             peerTurnSettled handlers chat-inbox.js dispatches to;
   *                             chat-peer-activity.js defines the chat:peerActivity
   *                             handler (the live sub-agent activity block) and MUST
   *                             load AFTER chat-render.js (it wraps S.appendBlock).
   *                             Classic scripts execute in document order.)
   *  32. chat-init.js          — initial renderTabBar() + "ready" handshake (MUST be last)
   */
  private static readonly SCRIPTS: string[] = [
    "markdown-highlight.js", "markdown-blocks.js", "markdown-renderer.js",
    "graph-viz.js", "export-ui.js",
    "chat-core.js", "chat-tabroute.js", "chat-context-usage.js", "chat-tabs.js", "chat-tabs-ui.js",
    // SA4E-454 dot 8.1 Muc 3: Left Subagent Rail module — after chat-tabs.js
    // (it reads S.tabs/S.switchToTab) and before chat-init.js (initial render).
    // SA4E-454 UI Polish: the run tier (chat-subagent-runs.js) loads first.
    "chat-subagent-runs.js",
    "chat-subagent-rail.js",
    "chat-input.js", "chat-attachments.js", "chat-toolbar.js", "chat-tool-approval.js",
    // SA4E-390 AC6: full Model Picker popup (Search / Recent / grouped list /
    // Free badge / Esc·Ctrl+A·Ctrl+F) — loads before chat-model.js so the
    // model button opens the popup instead of the legacy dropdown.
    "model-picker-popup.js", "chat-model.js",
    "chat-inbox.js", "chat-send.js", "chat-messages.js",
    // SA4E-391: flat OpenCode-style renderer replaces the per-cycle/work-trace
    // machinery (chat-cycle/chat-thinking/chat-trace/chat-toolcall/chat-toolupdate/chat-tools).
    "chat-render.js", "chat-render-tool.js", "chat-stream.js",
    "chat-peer-ui.js", "chat-peer-activity.js", "chat-chips.js", "chat-pipeline.js", "chat-codeactions.js", "chat-tabsync.js",
    "chat-sidebar.js", "chat-harness-config.js", "chat-jobs-ui.js",
    "chat-jump-pill.js", "chat-steering.js", "chat-slash.js", "chat-slash-ui.js",
    // SA4E-445: the "clear all chat history" handler (drops the webview's own
    // copy of the transcript) — loads before chat-init.js so the initial
    // render finds it.
    "chat-history-clear.js",
    "chat-init.js",
  ];

  static build(webview: vscode.Webview, extensionUri: vscode.Uri): string {
    const nonce = getNonce();
    const scripts = ChatHtmlBuilder.scriptsHtml(webview, extensionUri, nonce);
    // SA4E-445 FIX (PHẦN 14): the scripts MUST stay at the END of the <body>.
    // A classic <script> in the <head> runs BEFORE the body is parsed ⇒
    // `document.getElementById("chat-messages")` is null ⇒ the whole panel
    // breaks (no tab bar, the "+" button unbound). The DOM they query has to
    // exist BEFORE they run.
    return `<!DOCTYPE html>
<html lang="en">
<head>
    ${ChatHtmlBuilder.headHtml(webview, extensionUri, nonce)}
</head>
<body>
    ${ChatHtmlBuilder.bodyHtml()}
    ${scripts}
</body>
</html>`;
  }

  /** The <head> block (CSP + the stylesheets). */
  private static headHtml(webview: vscode.Webview, extensionUri: vscode.Uri, nonce: string): string {
    const csp = webview.cspSource;
    const toUri = (f: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "webview-assets", "chat", f));
    return `<meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${csp} 'unsafe-inline'; img-src ${csp} data:; font-src ${csp}; connect-src 'none';">
    <link rel="stylesheet" href="${toUri("chat.css")}">
    <link rel="stylesheet" href="${toUri("chat-blocks.css")}">
    <link rel="stylesheet" href="${toUri("export.css")}">
    <title>Chat Panel</title>`;
  }

  private static scriptsHtml(webview: vscode.Webview, extensionUri: vscode.Uri, nonce: string): string {
    return ChatHtmlBuilder.SCRIPTS
      .map((f) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "webview-assets", "chat", f)))
      .map((uri) => `<script nonce="${nonce}" src="${uri}"></script>`)
      .join("\n    ");
  }

  private static bodyHtml(): string {
    return `<div id="chat-root">
        ${ChatHtmlBuilder.headerHtml()}
        ${ChatHtmlBuilder.tabBarHtml()}
        <div id="chat-body">
            ${ChatHtmlBuilder.subagentRailHtml()}
            ${ChatHtmlBuilder.mainContentHtml()}
            ${ChatHtmlBuilder.sidebarHtml()}
        </div>
    </div>
    ${ChatHtmlBuilder.sidebarPopupHtml()}`;
  }

  private static sidebarPopupHtml(): string {
    return `<div id="oc-sidebar-popup" class="oc-popup hidden" role="dialog" aria-modal="true">
      <div class="oc-popup-header">
        <span class="oc-popup-title" id="oc-popup-title">Details</span>
        <button class="oc-popup-close" id="oc-popup-close" title="Close (Esc)">&times;</button>
      </div>
      <div class="oc-popup-content" id="oc-popup-content"></div>
    </div>
    <div id="oc-popup-backdrop" class="oc-popup-backdrop hidden"></div>`;
  }

  private static mainContentHtml(): string {
    return `<div id="chat-main">
        ${ChatHtmlBuilder.subagentBackBarHtml()}
        ${ChatHtmlBuilder.steeringHtml()}
        ${ChatHtmlBuilder.warningsHtml()}
        ${ChatHtmlBuilder.welcomeHtml()}
        <div id="chat-messages" class="hidden"></div>
        ${ChatHtmlBuilder.contextNoticeHtml()}
        ${ChatHtmlBuilder.inputAreaHtml()}
    </div>`;
  }

  /**
   * SA4E-454 1C: the UX Context Notice banner sits DIRECTLY ABOVE the input
   * area (non-blocking) so it is visible exactly where the user types.
   */
  private static contextNoticeHtml(): string {
    return `<div id="context-notice" class="context-notice hidden" role="status" aria-live="polite">
  <div class="context-notice-content" id="context-notice-content"></div>
  <button class="context-notice-dismiss" id="context-notice-dismiss" title="Dismiss" aria-label="Dismiss context notice">&times;</button>
</div>`;
  }

  /** SA4E-391: right sidebar — Context tokens + MCP server list (OpenCode). */
  private static sidebarHtml(): string {
    return `<div id="oc-sidebar">
      <div class="oc-sb-title" id="oc-sb-session">SDLC Pipeline</div>
      <div class="oc-sb-section" id="oc-sb-context">
        <div class="oc-sb-head">Context</div>
        <div class="oc-sb-row" id="oc-ctx-tokens">0 tokens</div>
        <div class="oc-sb-row" id="oc-ctx-pct">0% used</div>
      </div>
      <div class="oc-sb-section" id="oc-sb-mcp">
        <div class="oc-sb-head">MCP</div>
        <div id="oc-mcp-list"><div class="oc-sb-row">—</div></div>
      </div>
      <div class="oc-sb-section" id="oc-sb-harness" title="Configure thinking token cap"><div class="oc-sb-head">Harness</div><div class="oc-sb-row" id="oc-harness-cap-val">Cap: Auto</div></div>
      <div class="oc-sb-section" id="oc-sb-jobs" title="View or Pause/Resume durable background jobs"><div class="oc-sb-head">Jobs</div><div class="oc-sb-row" id="oc-jobs-val">Idle</div></div>
    </div>`;
  }

  private static headerHtml(): string {
    return `<div id="chat-header"><div class="header-left"><div class="context-usage-icon" id="context-usage-icon" aria-label="Context window usage"><svg viewBox="0 0 20 20"><circle class="arc-bg" cx="10" cy="10" r="8" /><circle class="arc-progress safe" cx="10" cy="10" r="8" stroke-dasharray="50.27" stroke-dashoffset="50.27" transform="rotate(-90 10 10)" /></svg><span class="context-usage-tooltip" id="context-tooltip">0 / 128,000 tokens (0%)</span></div><span class="context-usage-label" id="context-usage-label"></span><span class="header-title">SDLC Pipeline</span></div><span id="status-indicator" class="status disconnected">disconnected</span></div>`;
  }

  private static tabBarHtml(): string {
    // SA4E-454 dot 8.1 Muc 3: root tabs only (subagents live in the Left
    // Subagent Rail) — the archived-tabs popover button is GONE.
    return `<div id="tab-bar" role="tablist" aria-label="Conversation tabs"><button class="tab-add-btn" id="tab-add-btn" title="New conversation (Ctrl+Shift+T)" aria-label="New tab">+</button></div>`;
  }

  /** SA4E-454 dot 8.1 Muc 3: Left Subagent Rail (master-detail master list). */
  private static subagentRailHtml(): string {
    return `<aside id="subagent-rail" class="hidden" aria-label="Subagents"></aside>`;
  }

  /** SA4E-454 dot 8.1 Muc 3: back bar shown while a subagent tab is active. */
  private static subagentBackBarHtml(): string {
    return `<div id="subagent-back-bar" class="hidden"><button type="button" id="subagent-back-btn" class="subagent-back-btn" title="Back to the coordinator tab">&#x2190; <span id="subagent-back-label">Coordinator</span></button></div>`;
  }

  private static steeringHtml(): string {
    return `<div class="steering-section" id="steering-section"><div class="steering-header" id="steering-header"><span class="steering-chevron">&#x25B6;</span><span>Included Rules</span><span id="steering-count">(0)</span></div><div class="steering-list" id="steering-list"></div></div>`;
  }

  private static warningsHtml(): string {
    return `<div class="context-full-warning" id="context-full-warning"><span>Context window is full.</span><span class="new-tab-link" id="full-new-tab">Start new tab</span></div><div class="context-toast" id="context-toast"><span id="toast-text">Context usage at 95%</span><button class="toast-dismiss" id="toast-dismiss">&times;</button></div><div id="working-bar"><span class="working-label"><span id="working-text">Working...</span></span><div class="working-actions"><button id="approve-btn" title="Approve this tool" style="display:none;">Approve</button><button id="reject-btn" title="Reject this tool" style="display:none;">Reject</button><button id="cancel-btn" title="Cancel">Cancel</button><button id="follow-btn" title="Follow output">Follow &#x1F441;</button></div></div>`;
  }

  private static welcomeHtml(): string {
    return `<div id="welcome-state"><h3>SDLC Pipeline Agent</h3><p>Ask a question or describe a task. Use ticket keys to trigger the full pipeline.</p><div class="welcome-suggestions"><button data-cmd="KSA-XXX tao BRD">&#x1F4CB; Create BRD from ticket</button><button data-cmd="KSA-XXX tao FSD">&#x1F4D0; Create FSD from ticket</button><button data-cmd="KSA-XXX tao tai lieu day du">&#x1F4DA; Full pipeline</button><button data-cmd="status">&#x1F4CA; Show pipeline status</button><button data-cmd="resume">&#x25B6; Resume paused pipeline</button></div></div>`;
  }

  private static inputAreaHtml(): string {
    return `<div id="chat-input-area"><div id="input-context-chips"></div><div class="input-wrapper"><div id="chat-input" contenteditable="true" role="textbox" aria-multiline="true" aria-placeholder="Ask a question or describe a task..."></div><div id="input-attachments"></div><div class="input-toolbar"><div class="input-toolbar-left"><button class="toolbar-btn" id="ctx-btn" title="Add context (#)">#</button><button class="toolbar-btn" id="attach-btn" title="Attach file">&#x1F4CE;</button><button class="toolbar-btn" id="stop-btn" title="Stop" style="display:none;">&#x23F9;</button><button class="toolbar-btn" id="export-btn" title="Export conversation (for AI analysis)">&#8681;</button><div class="export-menu hidden" id="export-menu"><div class="export-menu-title">Export this conversation</div><button data-format="markdown">Markdown (.md)</button><button data-format="json">JSON (.json)</button></div></div><div class="input-toolbar-right"><button class="model-selector" id="model-btn"><span id="model-label">Auto</span><span class="model-chevron">&#x25BC;</span></button><div class="autopilot-toggle on" id="autopilot-toggle"><span class="toggle-label">Autopilot</span><div class="toggle-track"><div class="toggle-thumb"></div></div></div><button id="send-btn" title="Send">&#x2191;</button></div><div class="model-dropdown hidden" id="model-dropdown"><button data-model="auto" class="active">Auto</button></div><div class="context-menu hidden" id="context-menu"><button data-ctx="file"><span class="ctx-icon">&#x1F4C4;</span> Files</button><button data-ctx="spec"><span class="ctx-icon">&#x1F4CB;</span> Spec</button><button data-ctx="gitDiff"><span class="ctx-icon">&#x1F500;</span> Git Diff</button><button data-ctx="terminal"><span class="ctx-icon">&#x1F4BB;</span> Terminal</button><button data-ctx="problems"><span class="ctx-icon">&#x26A0;</span> Problems</button><button data-ctx="folder"><span class="ctx-icon">&#x1F4C1;</span> Folder</button><button data-ctx="currentFile"><span class="ctx-icon">&#x1F4DD;</span> Current File</button><button data-ctx="steering"><span class="ctx-icon">&#x1F9ED;</span> Steering</button><button data-ctx="mcp"><span class="ctx-icon">&#x1F50C;</span> MCP</button></div><div class="slash-popup hidden" id="slash-popup" role="listbox" aria-label="Slash commands"><div class="slash-section"><div class="slash-section-title">Agents</div><div id="slash-agents-list"></div></div><div class="slash-section"><div class="slash-section-title">Steering Rules</div><div id="slash-steering-list"></div></div><div class="slash-section"><div class="slash-section-title">Skills</div><div id="slash-skills-list"></div></div></div></div></div></div>`;
  }
}
