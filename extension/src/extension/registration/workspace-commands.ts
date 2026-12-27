/**
 * SA4E-445 PHẦN 17 — the COMMAND registrations of the workspace activation.
 *
 * Split out of workspace-init.ts (the 200-line budget).
 *
 * WHY HERE AND NOT IN THE ChatPanelProvider CONSTRUCTOR:
 *   a command id can be registered only ONCE per activation — a second
 *   `ChatPanelProvider` would throw "command 'sdlcAgents.clearChatHistory'
 *   already exists". Every command of the panel is therefore registered from
 *   ONE place, with ONE extension context.
 */
import * as vscode from "vscode";
import { registerCommands } from "../../commands/CommandRegistrar";
import { registerLlmCommands } from "../../commands/LlmCommands";
import { registerChatHistoryCommand } from "./chat-history-command";
import { SANDBOX_ALLOWED_KEYS } from "../../chat-panel/sandbox-approval-store";
import { registerBackendUrlWatcher } from "./backend-url";
import { KnowledgeClient } from "../../knowledge-client";
import { SessionManager } from "../../chat";
import { DiffTracker } from "../../chat/diff/DiffTracker";
import { DiffOriginalProvider } from "../../chat/diff/DiffOriginalProvider";
import { SessionLifecycleEmitter } from "../../chat/engine/SessionLifecycleEmitter";
import { openAgenticChat } from "./agentic-chat";
import { getSetting } from "../../config/settings-migration";
import { getProjectId } from "./project-id";
import { runtime } from "./state";
import type { ChatPanelProvider } from "../../chat-panel/chat-panel-provider";

/** Register EVERY command of the chat panel (one context, one activation). */
export function registerChatPanelCommands(
  context: vscode.ExtensionContext,
  chatPanelProvider: ChatPanelProvider,
  workspaceRoot: string,
  backendUrl: string,
  outputChannel: vscode.OutputChannel,
): void {
  registerLlmCommands(context, chatPanelProvider);
  registerCommands(context, {
    mcpManager: runtime.mcpManager, panelManager: runtime.panelManager,
    authManager: runtime.authManager, treeProvider: runtime.treeProvider, workspaceRoot,
  });
  registerChatHistoryCommand(context, chatPanelProvider);
  registerClearToolApprovalsCommand(context);
  registerAgenticChatCommand(context, workspaceRoot, chatPanelProvider, backendUrl);
  registerBackendUrlWatcher(context, outputChannel);
  registerDiffTracking(context, chatPanelProvider);
}

/** Clear saved workspace/global in-chat tool approval grants so approval cards appear again. */
function registerClearToolApprovalsCommand(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("sdlcAgents.clearToolApprovals", async () => {
      const ws = context.workspaceState.get<unknown[]>(SANDBOX_ALLOWED_KEYS);
      const gl = context.globalState.get<unknown[]>(SANDBOX_ALLOWED_KEYS);
      const wsCount = Array.isArray(ws) ? ws.length : 0;
      const glCount = Array.isArray(gl) ? gl.length : 0;
      await context.workspaceState.update(SANDBOX_ALLOWED_KEYS, undefined);
      await context.globalState.update(SANDBOX_ALLOWED_KEYS, undefined);
      vscode.window.showInformationMessage(
        `Cleared saved tool approvals (workspace: ${wsCount}, global: ${glCount}).`,
      );
    }),
  );
}

/** SA4E-85: register the Agentic Chat command + SessionManager (Backend KB hydrate). */
function registerAgenticChatCommand(
  context: vscode.ExtensionContext,
  workspaceRoot: string,
  chatPanelProvider: ChatPanelProvider,
  backendUrl: string,
): void {
  const kbClient = new KnowledgeClient(backendUrl, {
    getHeaders: () => {
      const headers: Record<string, string> = { "X-Project-Id": getProjectId() };
      const token = runtime.authManager?.getTokenSync();
      if (token) { headers["Authorization"] = `Bearer ${token}`; }
      return headers;
    },
  });
  runtime.sessionManager = new SessionManager(workspaceRoot, kbClient);
  context.subscriptions.push(
    vscode.commands.registerCommand("sdlcAgents.openAgenticChat", () => {
      openAgenticChat(context, workspaceRoot, chatPanelProvider);
    })
  );
}

/** SA4E-183: DiffTracker + SessionLifecycleEmitter wiring. */
function registerDiffTracking(context: vscode.ExtensionContext, chatPanelProvider: ChatPanelProvider): void {
  runtime.sessionLifecycle = new SessionLifecycleEmitter();
  runtime.diffTracker = new DiffTracker(null, getSetting<boolean>('diffTracker.enabled', 'diffTracker.enabled', true));
  const diffOriginalProvider = new DiffOriginalProvider(runtime.diffTracker);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('diff-original', diffOriginalProvider)
  );
  // DiffTracker resets on new session
  runtime.sessionLifecycle.on('session:created', () => runtime.diffTracker?.clearSession());
  context.subscriptions.push({ dispose: () => { runtime.sessionLifecycle?.dispose(); runtime.diffTracker?.dispose(); } });
  chatPanelProvider.setDiffTracker(runtime.diffTracker);
}
