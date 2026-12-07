/**
 * SA4E-445 — the "Clear ALL chat history" command.
 *
 * The command is REGISTERED (not hidden) so the user can run it from the
 * command palette; the MCP tool `ide_current_executeCommand` runs the very
 * same id in the LIVE IDE — no Kiro restart, no window reload.
 */
import * as vscode from "vscode";
import type { ChatPanelProvider } from "../../chat-panel/chat-panel-provider";

/** Register the command that wipes every trace of the SDLC Chat history. */
export function registerChatHistoryCommand(
  context: vscode.ExtensionContext,
  chatPanelProvider: ChatPanelProvider,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("sdlcAgents.clearChatHistory", async () => {
      try {
        const result = await chatPanelProvider.clearAllChatHistory();
        vscode.window.showInformationMessage(
          `SDLC Chat: chat history cleared (${result.tabsCleared} tab(s)).`,
        );
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`SDLC Chat: could not clear the chat history — ${message}`);
        throw err;
      }
    }),
  );
}
