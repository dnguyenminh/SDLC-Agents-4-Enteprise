/**
 * Workspace-scoped activation pipeline — builds every manager, wires the chat
 * + enrichment + MCP features, and starts the server.
 * Extracted from extension.ts initializeWorkspace (BR-18 file-size limit).
 *
 * SA4E-445 PHẦN 17: the managers + the services moved to workspace-managers.ts
 * and the command registrations to workspace-commands.ts (the 200-line budget;
 * `initializeWorkspace` was a 61-line body).
 */
import * as vscode from "vscode";
import { getBackendUrl, DEFAULT_BACKEND_URL } from "../../config/backend-url";
import { ChatPanelProvider } from "../../chat-panel/chat-panel-provider";
import { installSandboxApprovalStore } from "../../chat-panel/sandbox-approval-bridge";
import { deriveProjectId, setProjectId, getProjectId } from "./project-id";
import { buildWorkspaceManagers, startWorkspaceServices, wireAuthProviders } from "./workspace-managers";
import { registerChatPanelCommands } from "./workspace-commands";
import { runtime } from "./state";

/** The chat panel of the workspace (registered as the SDLC Chat view). */
function createChatPanel(
  context: vscode.ExtensionContext,
  workspaceRoot: string,
  backendUrl: string,
): ChatPanelProvider {
  const engineSessionConfig = createWorkspaceEngineSessionConfig(backendUrl);
  const chatPanelProvider = new ChatPanelProvider(
    context.extensionUri, runtime.mcpManager!, workspaceRoot,
    context.secrets, context.workspaceState, context, engineSessionConfig,
  );
  // sandbox_exec "Allow in this workspace / in all workspaces" persist on the Mementos.
  installSandboxApprovalStore(context.workspaceState, context.globalState);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(ChatPanelProvider.viewType, chatPanelProvider, { webviewOptions: { retainContextWhenHidden: true } }),
    chatPanelProvider,
  );
  return chatPanelProvider;
}

/**
 * Initialize everything that requires a workspace folder. Ordering is
 * significant — managers are created, then wired, then started.
 */
export async function initializeWorkspace(context: vscode.ExtensionContext, workspaceRoot: string): Promise<void> {
  setProjectId(await deriveProjectId(workspaceRoot));

  const outputChannel = vscode.window.createOutputChannel("Kiro MCP Server");
  context.subscriptions.push(outputChannel);

  const backendUrl = resolveBackendUrl();
  const mcpConfig = vscode.workspace.getConfiguration("sdlcAgents");

  await buildWorkspaceManagers(context, workspaceRoot, backendUrl, outputChannel);
  wireAuthProviders();

  const chatPanelProvider = createChatPanel(context, workspaceRoot, backendUrl);
  registerChatPanelCommands(context, chatPanelProvider, workspaceRoot, backendUrl, outputChannel);
  await startWorkspaceServices(context, workspaceRoot, backendUrl, outputChannel, mcpConfig);
}

/** SA4E-411 Wave 3: live backend engine config with fail-open JWT token + projectId getters. */
export function createWorkspaceEngineSessionConfig(backendUrl: string) {
  return {
    baseUrl: backendUrl,
    getAuthToken: async (): Promise<string | undefined> => {
      const token = (await runtime.authManager?.getAccessToken()) || runtime.authManager?.getTokenSync();
      return typeof token === "string" && token.trim() ? token.trim() : undefined;
    },
    getProjectId: (): string | undefined => {
      const pid = getProjectId();
      return typeof pid === "string" && pid.trim() ? pid.trim() : undefined;
    },
  };
}

/** Resolve backend.url; validation failures fall back to the loopback default. */
function resolveBackendUrl(): string {
  try {
    return getBackendUrl();
  } catch (err: any) {
    console.warn(`[Security] backend.url validation failed at activate: ${err?.message} — falling back to loopback default`);
    return DEFAULT_BACKEND_URL;
  }
}
