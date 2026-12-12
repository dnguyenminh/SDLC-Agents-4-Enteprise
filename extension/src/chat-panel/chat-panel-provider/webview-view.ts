/**
 * ChatPanelProvider — webview view wiring (options, html, message/visibility/
 * status/config listeners). Extracted from ChatPanelProvider.resolveWebviewView
 * and getHtml; behavior + localResourceRoots are preserved exactly.
 */

import * as vscode from "vscode";
import type { IServerManager } from "../../types/server-types";
import type { ChatWebviewToExtMessage } from "../message-protocol";

/** Wire every view listener for the SDLC Chat panel sidebar. */
export function setupChatPanelView(
  webviewView: vscode.WebviewView,
  extensionUri: vscode.Uri,
  onRouteMessage: (msg: ChatWebviewToExtMessage) => void,
  onViewDisposed: () => void,
  onVisibilityChanged: (view: vscode.WebviewView) => void,
  onServerStatusChange: () => void,
  onConfigChange: (e: vscode.ConfigurationChangeEvent) => void,
  mcpManager: IServerManager,
  disposables: vscode.Disposable[],
): void {
  webviewView.webview.options = {
    enableScripts: true,
    localResourceRoots: [
      vscode.Uri.joinPath(extensionUri, "webview-assets"),
      vscode.Uri.joinPath(extensionUri, "out"),
    ],
  };
  webviewView.webview.html = buildChatHtml(webviewView.webview, extensionUri);
  webviewView.webview.onDidReceiveMessage((msg) => onRouteMessage(msg), undefined, disposables);
  webviewView.onDidDispose(() => onViewDisposed());
  webviewView.onDidChangeVisibility(() => onVisibilityChanged(webviewView));
  mcpManager.onStatusChange(() => onServerStatusChange(), undefined, disposables);
  disposables.push(vscode.workspace.onDidChangeConfiguration((e) => onConfigChange(e)));
}

/** Build the sidebar HTML (lazy require — only needed when a view resolves). */
export function buildChatHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const { ChatHtmlBuilder } = require("../ChatHtmlBuilder");
  return ChatHtmlBuilder.build(webview, extensionUri);
}