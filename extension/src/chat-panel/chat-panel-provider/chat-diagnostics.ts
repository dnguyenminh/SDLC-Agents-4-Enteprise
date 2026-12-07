/**
 * Read-only chat diagnostics snapshot for live IDE verification.
 * Never exposes secret/token values — reports boolean `hasAuthToken` only.
 */

import { readProviderTurnConfig } from "../../pi-workflow/pi-provider-config-bridge";
import { getSessionHostEnginePin } from "../../pi-workflow/session-host/registry";
import { resolveChatEngineSessionConfig } from "./engine-factory";
import type { IServerManager } from "../../types/server-types";
import type { EngineSessionClientConfig } from "../../pi-agent/engine-session-client";

export interface ChatDiagnosticsSnapshot {
  backendUrl: string;
  provider: string;
  baseUrl: string;
  model: string;
  projectId: string;
  hasAuthToken: boolean;
  enginePin: unknown;
}

export interface ChatDiagnosticsInput {
  mcpManager: IServerManager;
  workspaceRoot: string;
  tabId: string;
  engineSessionConfig?: EngineSessionClientConfig;
  getEnginePin?: (tabId: string) => Promise<unknown>;
}

/** Collaborators the provider-level diagnostics wrapper needs. */
export interface ProviderDiagnosticsHost {
  mcpManager: IServerManager;
  workspaceRoot: string;
  engineSessionConfig?: EngineSessionClientConfig;
  resolveTabId: () => string;
  /** Only when an engine exists (mocked/null engine ⇒ undefined). */
  getEnginePin?: (tabId: string) => Promise<unknown>;
}

/** Resolve the tab id then collect the read-only diagnostics snapshot. */
export function collectProviderChatDiagnostics(host: ProviderDiagnosticsHost): Promise<ChatDiagnosticsSnapshot> {
  const tabId = host.resolveTabId();
  return collectChatDiagnostics({
    mcpManager: host.mcpManager,
    workspaceRoot: host.workspaceRoot,
    tabId,
    engineSessionConfig: host.engineSessionConfig,
    getEnginePin: host.getEnginePin,
  });
}

async function safeRead<T>(fn?: () => Promise<T> | T): Promise<T | undefined> {
  if (!fn) return undefined;
  try { return await fn(); } catch { return undefined; }
}

export async function collectChatDiagnostics(
  input: ChatDiagnosticsInput,
): Promise<ChatDiagnosticsSnapshot> {
  const cfg = resolveChatEngineSessionConfig(input.mcpManager, input.engineSessionConfig);
  const llm = readProviderTurnConfig();
  const [token, projectId, enginePin] = await Promise.all([
    safeRead(() => cfg?.getAuthToken?.()),
    safeRead(() => cfg?.projectId ?? cfg?.getProjectId?.()),
    safeRead(() => (
      input.getEnginePin
        ? input.getEnginePin(input.tabId)
        : getSessionHostEnginePin(input.workspaceRoot, input.tabId)
    )),
  ]);
  return {
    backendUrl: cfg?.baseUrl ?? "",
    provider: llm.providerId,
    baseUrl: llm.baseUrl ?? "",
    model: llm.configuredModelId,
    projectId: projectId ? String(projectId) : "",
    hasAuthToken: Boolean(typeof token === "string" && token.trim().length > 0),
    enginePin: enginePin ?? null,
  };
}
