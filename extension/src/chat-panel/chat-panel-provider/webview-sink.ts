/**
 * ChatPanelProvider — the outgoing webview sink (post-or-buffer while the view
 * is not resolved yet). Extracted from ChatPanelProvider.sendToWebview /
 * flushBuffer; behavior + log strings are preserved exactly.
 */

import * as vscode from "vscode";
import { ChatExtToWebviewMessage } from "../message-protocol";
import type { OriginTabStamper } from "./origin-tab-stamper";

/** Collaborators the webview sink needs from ChatPanelProvider. */
export interface WebviewSinkDeps {
  /** The view (undefined until resolveWebviewView — messages buffer). */
  getView: () => vscode.WebviewView | undefined;
  /** SA4E-391 Bug 1 origin-tab stamping before every send. */
  stamper: OriginTabStamper;
  /** Record engine run ids from engine-emitted messages (ChatStateManager). */
  recordEngineRun: (msg: ChatExtToWebviewMessage) => void;
}

/** Send messages to the webview, buffering them while no view exists. */
export class WebviewSink {
  private messageBuffer: ChatExtToWebviewMessage[] = [];

  constructor(private readonly deps: WebviewSinkDeps) {}

  /** Stamp origin, record engine runs, then post (or buffer while no view). */
  send(msg: ChatExtToWebviewMessage): void {
    this.deps.stamper.stamp(msg);
    this.deps.recordEngineRun(msg);
    const view = this.deps.getView();
    if (view) this.postNow(view, msg);
    else this.buffer(msg);
  }

  /** Flush the buffered messages when the view becomes visible. */
  flushTo(webviewView: vscode.WebviewView): void {
    if (!webviewView.visible || this.messageBuffer.length === 0) return;
    for (const msg of this.messageBuffer) {
      webviewView.webview.postMessage(msg);
    }
    this.messageBuffer = [];
  }

  private postNow(view: vscode.WebviewView, msg: ChatExtToWebviewMessage): void {
    view.webview.postMessage(msg);
    if ((msg as any).type === "serverStatus") {
      console.log(`[ChatPanel] postMessage serverStatus: ${(msg as any).status}`);
    }
  }

  private buffer(msg: ChatExtToWebviewMessage): void {
    this.messageBuffer.push(msg);
    if (this.messageBuffer.length > 200) { this.messageBuffer.shift(); }
  }
}