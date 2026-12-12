/**
 * status-handler — implementation of the `sdlcAgents.status` command.
 * Split from command-handlers (BUG-SA4E-431): the command must not hold its
 * promise open while the status dialog waits for user input, otherwise
 * `commands.executeCommand` callers (e.g. ide_current_executeCommand
 * automation) block until the dialog is dismissed.
 */
import * as vscode from "vscode";
import { checkStatus, getVersionReport } from "../injector";
import { getWorkspaceRoot } from "./workspace-root";
export function handleStatus(context: vscode.ExtensionContext): void {
  const root = getWorkspaceRoot();
  if (!root) { return; }
  const status = checkStatus(root);
  const lines = Object.entries(status).map(([id, exists]) => `${exists ? "✅" : "❌"} ${id}`);
  // BUG-SA4E-431: do NOT await the dialog. Awaiting held the command promise
  // open until the user answered the status window, which blocked
  // ide_current_executeCommand (and any command automation) for as long as
  // the dialog stayed open. Follow-up actions are wired via .then() so they
  // still run when the user picks them after the command has resolved.
  void vscode.window
    .showInformationMessage(`SDLC Status:\n${lines.join("\n")}`, "Show File Versions", "Inject Missing", "Close")
    .then((action) => {
      if (action === "Show File Versions") {
        const ch = vscode.window.createOutputChannel("SDLC File Versions"); ch.show();
        ch.appendLine(getVersionReport(root, context.extensionPath));
      } else if (action === "Inject Missing") { void vscode.commands.executeCommand("sdlcAgents.injectSelective"); }
    });
}
