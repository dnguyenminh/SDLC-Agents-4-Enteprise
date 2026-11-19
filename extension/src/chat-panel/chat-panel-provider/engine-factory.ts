/**
 * ChatPanelProvider — PiWorkflowAdapter construction (lazy engine factory).
 * Extracted from ChatPanelProvider.getEngine; the adapter configuration,
 * event fan-out behavior and comments are preserved exactly.
 */

import * as vscode from "vscode";
import { PiWorkflowAdapter, KbRemoteCheckpointerStore } from "../../pi-workflow";
import { createLlmProvider } from "../../mcp/providers";
import { ChatExtToWebviewMessage } from "../message-protocol";
import type { IServerManager } from "../../types/server-types";
import type { EngineSessionClientConfig } from "../../pi-agent/engine-session-client";
import { buildEngineSessionConfig } from "../../pi-workflow/session-host/engine-pin";
import { getProjectId } from "../../extension/registration/project-id";

/** Fail-open token getter reading the live runtime auth provider when available. */
function readGlobalAuthToken(): string | undefined {
  try {
    const provider = (globalThis as { __authTokenProvider?: () => string }).__authTokenProvider;
    const token = typeof provider === "function" ? provider() : undefined;
    return typeof token === "string" && token.trim() ? token.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Fail-open workspace projectId getter reading the initialized workspace project id. */
function readWorkspaceProjectId(): string | undefined {
  try {
    const pid = getProjectId();
    return typeof pid === "string" && pid.trim() ? pid.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Resolve EngineSessionClientConfig from explicit composition-root config or live port. */
export function resolveChatEngineSessionConfig(
  mcpManager: IServerManager,
  explicit?: EngineSessionClientConfig,
): EngineSessionClientConfig | undefined {
  const hasGlobalAuth = typeof (globalThis as { __authTokenProvider?: unknown }).__authTokenProvider === "function";
  const projectGetter = readWorkspaceProjectId() || !explicit ? readWorkspaceProjectId : undefined;
  return buildEngineSessionConfig(
    mcpManager,
    explicit,
    hasGlobalAuth ? readGlobalAuthToken : undefined,
    projectGetter,
  );
}

export function createChatEngine(
  mcpManager: IServerManager,
  workspaceRoot: string,
  secrets: vscode.SecretStorage | undefined,
  sendToWebview: (msg: ChatExtToWebviewMessage) => void,
  /**
   * Fan-out subscribers for engine messages (streaming-identity fix).
   * The sidebar consumes via sendToWebview; the Agentic Chat panel
   * subscribes here so engine responses actually reach it (previously
   * handleEngineEvent had zero callers — send-only dead panel).
   */
  engineListeners: Set<(msg: ChatExtToWebviewMessage) => void>,
  engineSessionConfig?: EngineSessionClientConfig,
  onContextWindowDetected?: (windowSize: number) => void,
): PiWorkflowAdapter {
  return new PiWorkflowAdapter({
    mcpManager,
    workspaceRoot,
    onEvent: (msg: ChatExtToWebviewMessage) => {
      sendToWebview(msg);
      for (const listener of engineListeners) {
        try {
          listener(msg);
        } catch {
          // One bad subscriber must not break the sidebar.
        }
      }
    },
    llmProvider: secrets ? createLlmProvider(secrets) : undefined,
    checkpointerStore: new KbRemoteCheckpointerStore({
      workspaceRoot,
    }),
    secrets,
    engineSessionConfig: resolveChatEngineSessionConfig(mcpManager, engineSessionConfig),
    onContextWindowDetected,
  });
}
