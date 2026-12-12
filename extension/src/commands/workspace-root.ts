/**
 * workspace-root — resolve the first workspace folder path.
 * Split from command-handlers so lightweight command handlers (e.g.
 * status-handler) can depend on it without importing the heavy
 * command-handlers module graph (webview panels, auth, injector chain).
 */
import * as vscode from "vscode";

export function getWorkspaceRoot(): string | undefined {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length > 0 ? folders[0].uri.fsPath : undefined;
}
