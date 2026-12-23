/**
 * ChatPanelProvider — reaction to configuration changes (LLM provider/model,
 * provider base URLs). Extracted from ChatPanelProvider.onConfigChange;
 * behavior is preserved exactly. SA4E-370: listens on new dotted keys only.
 * Legacy flat keys are handled by one-time migration at activation.
 */

import * as vscode from "vscode";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import { createLlmProvider } from "../../mcp/providers";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import { evictAllSessionHosts } from "../../pi-workflow/session-host/registry";

/** Collaborators the config-change reaction needs from ChatPanelProvider. */
export interface ChatConfigDeps {
  peekEngine: () => PiWorkflowAdapter | null;
  getSecrets: () => vscode.SecretStorage | undefined;
  sendModels: () => unknown;
  sendCombinedStatus: () => unknown;
  /** SA4E-454 dot 8.3: providerChanged evicts the cached SessionHost. */
  workspaceRoot?: string;
  getActiveTabId?: () => string | undefined;
}

/** The llm.provider/llm.model branch (SA4E-454 dot 8.3 Muc 4: evict + invalidate). */
function reactToProviderModelChange(providerChanged: boolean, deps: ChatConfigDeps): void {
  const engine = deps.peekEngine();
  const secrets = deps.getSecrets();
  if (engine && secrets) { engine.setLlmProvider(createLlmProvider(secrets)); }
  invalidateProviderTurnConfigCache();
  // A provider change invalidates EVERY tab's cached host (old base URL/key),
  // not only the active one — background tabs kept calling the old provider.
  if (providerChanged && deps.workspaceRoot) evictAllSessionHosts(deps.workspaceRoot);
  void deps.sendModels();
  void deps.sendCombinedStatus();
}

export function applyChatConfigChange(e: vscode.ConfigurationChangeEvent, deps: ChatConfigDeps): void {
  const providerChanged = e.affectsConfiguration("sdlcAgents.llm.provider");
  const modelChanged = e.affectsConfiguration("sdlcAgents.llm.model");
  if (providerChanged || modelChanged) {
    reactToProviderModelChange(providerChanged, deps);
  }
  const baseUrlChanged = [
    "llm.anthropic.baseUrl",
    "llm.openai.baseUrl",
    "llm.ollama.baseUrl",
  ].some(n =>
    e.affectsConfiguration(`sdlcAgents.${n}`));
  if (baseUrlChanged) {
    void deps.sendCombinedStatus();
  }
}
