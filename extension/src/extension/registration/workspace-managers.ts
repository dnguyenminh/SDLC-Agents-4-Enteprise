/**
 * SA4E-445 PHẦN 17 — the MANAGERS + the SERVICES of the workspace activation.
 *
 * Split out of workspace-init.ts: that file was at the 200-line budget and
 * `initializeWorkspace` was a 61-line body (a recorded gate debt).
 */
import * as vscode from "vscode";
import { AuthManager } from "../../auth/AuthManager";
import { StatusBarManager } from "../../ui/status-bar";
import { McpServerManager } from "../../mcp-server-manager";
import { WebviewPanelManager } from "../../webview-panel-manager";
import { KbEventBus } from "../../kb-event-bus";
import { BasePanel } from "../../panels/base-panel";
import { setupAuthStateHandlers } from "./auth-state";
import { setupConfigWatcher, setupMcpStatusBroadcast, autoSpawnServer } from "./mcp-lifecycle";
import { registerEnrichmentFeatures } from "./enrichment";
import { initPlatformSwap } from "../../platform-swap";
import { runtime } from "./state";

/** Build every manager of the workspace (auth, status bar, MCP, panels). */
export async function buildWorkspaceManagers(
  context: vscode.ExtensionContext,
  workspaceRoot: string,
  backendUrl: string,
  outputChannel: vscode.OutputChannel,
): Promise<void> {
  runtime.authManager = new AuthManager(context.secrets, backendUrl);
  await runtime.authManager.initialize();

  runtime.statusBarManager = new StatusBarManager();
  runtime.statusBarManager.setAuthState(runtime.authManager.currentState);
  context.subscriptions.push(runtime.statusBarManager);

  runtime.mcpManager = new McpServerManager(workspaceRoot, outputChannel, runtime.authManager, backendUrl, context.secrets);
  context.subscriptions.push(runtime.mcpManager);

  runtime.kbEventBus = new KbEventBus(outputChannel, runtime.mcpManager);
  context.subscriptions.push(runtime.kbEventBus);

  runtime.panelManager = new WebviewPanelManager(runtime.mcpManager, context.extensionUri, runtime.kbEventBus);
  context.subscriptions.push(runtime.panelManager);
}

/** The auth token providers + the auth/tree wiring (after the managers). */
export function wireAuthProviders(): void {
  BasePanel.authTokenProvider = () => runtime.authManager?.getTokenSync() || "";
  (globalThis as any).__authTokenProvider = () => runtime.authManager?.getTokenSync() || "";
  setupAuthStateHandlers();
  // Tree view is already registered in activate(); bind it to the live manager.
  runtime.treeProvider?.attachMcpManager(runtime.mcpManager!);
}

/** The services that start AFTER the managers are ready. */
export async function startWorkspaceServices(
  context: vscode.ExtensionContext,
  workspaceRoot: string,
  backendUrl: string,
  outputChannel: vscode.OutputChannel,
  mcpConfig: vscode.WorkspaceConfiguration,
): Promise<void> {
  setupConfigWatcher(context, workspaceRoot, outputChannel);
  setupMcpStatusBroadcast(workspaceRoot);
  await autoSpawnServer(mcpConfig, outputChannel);
  await registerEnrichmentFeatures(context, backendUrl, outputChannel);
  // Initialize Platform Swap feature (IDE-aware agent config swap)
  await initPlatformSwap(context, workspaceRoot, outputChannel).catch((err) => {
    const msg = `[PlatformSwap] Init failed: ${err instanceof Error ? err.message : String(err)}`;
    outputChannel.appendLine(msg);
    console.warn(msg);
    vscode.window.showWarningMessage(`Platform Swap initialization failed. Agent config swapping will be unavailable. Check Output > Kiro MCP Server for details.`);
  });
}
