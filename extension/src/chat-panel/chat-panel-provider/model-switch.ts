/**
 * SA4E-454 dot 8.3 Muc 4 — the REAL provider/profile switch of an EXPLICIT
 * chat:setModel pick. Selecting a model used to change ONLY the model id —
 * the provider stayed on the old profile, the turn config cache stayed stale
 * and the cached SessionHost kept the OLD provider/baseUrl/key.
 *
 * Contract (explicit:true picks only):
 *  - `profileId` → ProviderConfigService.setActiveProfile + sync the flat
 *    `llm.provider` / `llm.model` (+ per-provider baseUrl when the profile
 *    carries a custom one);
 *  - `providerId` different from the active one → update `llm.provider` AND
 *    `llm.model`;
 *  - invalidateProviderTurnConfigCache() ALWAYS;
 *  - when the provider/profile changed → engine.setLlmProvider + the
 *    SessionHost is EVICTED (the next turn builds a fresh host on the new
 *    provider/baseUrl/key) + the status/models are refreshed.
 */
import * as vscode from "vscode";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import { createLlmProvider } from "../../mcp/providers";
import { ProviderConfigService } from "../../services/ProviderConfigService";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import { evictSessionHost } from "../../pi-workflow/session-host/registry";
import { PROVIDER_BASE_URL_KEYS } from "../../models/LlmProviderConfig";

export interface ModelSwitchMsg {
  model: string;
  providerId?: string;
  profileId?: string;
}

export interface ModelSwitchDeps {
  getEngine: () => PiWorkflowAdapter;
  secrets?: vscode.SecretStorage;
  globalState?: vscode.Memento;
  workspaceRoot: string;
  /** sendCombinedStatus + the model list refresh after a switch. */
  refresh: () => void;
}

/** Sync the flat llm.* settings from a profile row (provider/model/baseUrl). */
async function syncFlatFromProfile(prof: { provider: string; model: string; baseUrl?: string; useDefaultUrl: boolean }): Promise<string> {
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  await config.update("llm.provider", prof.provider, vscode.ConfigurationTarget.Global);
  await config.update("llm.model", prof.model === "auto" ? undefined : prof.model, vscode.ConfigurationTarget.Global);
  if (!prof.useDefaultUrl && prof.baseUrl) {
    const key = PROVIDER_BASE_URL_KEYS[prof.provider];
    if (key) await config.update(key, prof.baseUrl, vscode.ConfigurationTarget.Global);
  }
  return prof.model || "auto";
}

/** The profileId branch: activate + sync flat settings (returns model or null). */
async function switchToProfile(msg: ModelSwitchMsg, deps: ModelSwitchDeps): Promise<string | null> {
  // setActiveProfile/getProfileById never touch the secrets — the cast is safe.
  const svc = new ProviderConfigService(deps.secrets as vscode.SecretStorage, deps.globalState);
  const res = await svc.setActiveProfile(msg.profileId as string);
  if (!res.success) return null;
  const prof = await svc.getProfileById(msg.profileId as string);
  return prof ? await syncFlatFromProfile(prof) : null;
}

/**
 * Apply one EXPLICIT model pick. Returns true when the provider/profile
 * changed (the caller still updates the engine model + peer registry).
 */
export async function applyExplicitModelSwitch(
  msg: ModelSwitchMsg, currentProviderId: string, deps: ModelSwitchDeps,
): Promise<boolean> {
  let providerChanged = false;
  if (msg.profileId) {
    const model = await switchToProfile(msg, deps);
    if (model !== null) providerChanged = true;
  } else if (msg.providerId && msg.providerId !== currentProviderId) {
    const config = vscode.workspace.getConfiguration("sdlcAgents");
    await config.update("llm.provider", msg.providerId, vscode.ConfigurationTarget.Global);
    await config.update("llm.model", msg.model === "auto" ? undefined : msg.model, vscode.ConfigurationTarget.Global);
    providerChanged = true;
  }
  invalidateProviderTurnConfigCache();
  if (providerChanged) {
    if (deps.secrets) deps.getEngine().setLlmProvider(createLlmProvider(deps.secrets));
    // MUC 4 (BẮT BUỘC): the cached SessionHost pins the OLD provider/baseUrl/key.
    evictSessionHost(deps.workspaceRoot, deps.getEngine().getActiveTabId());
  }
  deps.refresh();
  return providerChanged;
}
