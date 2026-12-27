/**
 * ProfileSettingsHandlerOps — the NON-CRUD operations of the profile handler
 * (SA4E-454 dot 8.3 Muc 1: split out of ProfileSettingsHandler.ts for the
 * ≤200-line file standard). Ad-hoc modal test, Save All, real test + status
 * persist, model combobox fetch and the grouped picker data.
 */
import * as vscode from "vscode";
import type { ProviderConfigService } from "../../../services/ProviderConfigService";
import type { LlmTestService } from "../../../services/LlmTestService";
// SA4E-454 dot 8.3: the modal combobox fetches the TYPED server with the
// TYPED key — any registry provider (nvidia/openrouter/lmstudio/ollama).
import { fetchProviderModelsFor } from "../settings-provider-models";
// SA4E-454 dot 8.3.1: resolve the SAVED key (profile → flat) when the modal
// field is blank, so /v1/models works for an already-configured provider.
import { readLlmApiKey } from "../../../config/llm-secret-keys.js";

/** Dependencies shared by the operations. */
export interface ProfileOpsDeps {
  configService: ProviderConfigService;
  llmTestService: LlmTestService;
  postMessage: (msg: any) => void;
  /** Re-send the profile rows after a mutation. */
  sendProfiles: () => Promise<void>;
  /** SA4E-454 dot 8.3.1: SecretStorage for the saved-key fallback. */
  secrets?: vscode.SecretStorage;
}

/** A Save All row (label/provider/model/baseUrl — never a secret). */
export interface SaveAllRow {
  profileId: string;
  label: string;
  provider: string;
  baseUrl?: string;
  model: string;
  useDefaultUrl?: boolean;
}

export class ProfileSettingsHandlerOps {
  constructor(private readonly deps: ProfileOpsDeps) {}

  /** Route the ops-side messages (test / save-all / picker / modal fetch). */
  async handle(msg: any): Promise<boolean> {
    const routes: Record<string, () => Promise<void>> = {
      testProfile: () => this.testProfile(msg.profileId),
      testProfileConnection: () => this.testProfileConnection(msg),
      saveAllProfiles: () => this.saveAllProfiles(msg.profiles ?? []),
      getModelPickerGroups: () => this.sendModelPickerGroups(),
      getProviderModels: () => this.sendProviderModels(msg.provider, msg.baseUrl, msg.apiKey, msg.profileId),
    };
    const route = routes[msg.type];
    if (!route) return false;
    await route();
    return true;
  }

  /**
   * SA4E-390: the model combobox of the Edit Provider modal. baseUrl is the
   * value typed in the modal — fetch /v1/models from THAT server so the list
   * matches what the user is configuring (not the saved setting).
   */
  async sendProviderModels(provider: string, baseUrl?: string, apiKey?: string, profileId?: string): Promise<void> {
    try {
      if (!provider) { this.deps.postMessage({ type: "providerModels", provider, models: [] }); return; }
      // SA4E-454 dot 8.3: fetch the server the modal is CONFIGURING (typed
      // baseUrl + typed key) — the key is never logged. dot 8.3.1: a blank
      // typed key falls back to the SAVED key (profile → flat provider).
      const resolvedKey = await this.resolveModalKey(provider, profileId, apiKey);
      const models = await fetchProviderModelsFor(provider, baseUrl, resolvedKey) ?? [];
      this.deps.postMessage({ type: "providerModels", provider, models });
    } catch (err) {
      // Non-fatal: the combobox just stays free-text. Report empty list.
      this.deps.postMessage({ type: "providerModels", provider, models: [], error: (err as Error).message });
    }
  }

  /** The key for a modal fetch: typed → saved profile key → saved flat key. */
  private async resolveModalKey(provider: string, profileId: string | undefined, typedKey?: string): Promise<string | undefined> {
    const typed = (typedKey || "").trim();
    if (typed) return typed;
    const secrets = this.deps.secrets;
    if (!secrets) return undefined;
    if (profileId) {
      const profileKey = await readLlmApiKey(secrets, profileId);
      if (profileKey) return profileKey;
    }
    return readLlmApiKey(secrets, provider);
  }

  /**
   * SA4E-390: ad-hoc test for the Edit Provider modal. The profile is not yet
   * persisted, so test the typed provider/baseUrl directly via LlmTestService
   * (end-to-end real completion) and report back with the temp profileId.
   */
  async testProfileConnection(msg: {
    profileId: string;
    provider: string;
    baseUrl?: string;
    model?: string;
    /** SA4E-454 dot 8.3: the key typed in the modal (never logged/persisted). */
    apiKey?: string;
  }): Promise<void> {
    this.deps.postMessage({ type: "profileTestStarted", profileId: msg.profileId });
    const result = await this.deps.llmTestService.testProfile(msg.profileId, {
      provider: msg.provider,
      model: msg.model,
      baseUrl: msg.baseUrl,
      useDefaultUrl: !msg.baseUrl,
      // explicit ?? flat ?? profile key — resolved inside LlmTestService.
      apiKey: msg.apiKey,
      profileId: msg.profileId,
    });
    this.deps.postMessage({ type: "profileTested", profileId: msg.profileId, ...result });
  }

  /**
   * SA4E-390 Provider Table "Save All": upsert every provided row. API keys
   * are left untouched here (each row carries no secret — keys are saved
   * through the modal), so this persists label/provider/model/baseUrl only.
   */
  /** Upsert ONE Save All row (undefined error = ok). */
  private async upsertRow(row: SaveAllRow, existing: Array<{ profileId: string }>): Promise<string | undefined> {
    const payload = {
      id: row.profileId,
      label: row.label,
      provider: row.provider,
      baseUrl: row.baseUrl,
      model: row.model,
      useDefaultUrl: row.useDefaultUrl ?? !row.baseUrl,
    };
    const result = existing.some((p) => p.profileId === row.profileId)
      ? await this.deps.configService.editProfile(row.profileId, payload)
      : await this.deps.configService.addProfile(payload);
    return result.success ? undefined : `${row.label}: ${result.error}`;
  }

  async saveAllProfiles(rows: SaveAllRow[]): Promise<void> {
    try {
      const existing = await this.deps.configService.getProfileRows();
      let saved = 0;
      for (const row of rows || []) {
        const error = await this.upsertRow(row, existing);
        if (error) {
          this.deps.postMessage({ type: "saveAllResult", success: false, error });
          return;
        }
        saved++;
      }
      this.deps.postMessage({ type: "saveAllResult", success: true, message: `Saved ${saved} provider configuration(s).` });
      await this.deps.sendProfiles();
    } catch (err) {
      this.deps.postMessage({ type: "saveAllResult", success: false, error: (err as Error).message });
    }
  }

  /** Run the end-to-end probe for a saved profile + persist its status. */
  private async probeProfile(profileId: string, profile: any, fullProfile: any): Promise<any> {
    // SA4E-454 dot 8.3.2 P2: pass the profileId so the 🔄 Test button on a table
    // row reads the key stored under sdlcAgents.<profileId>ApiKey.
    const result = await this.deps.llmTestService.testProfile(profileId, {
      provider: profile.provider,
      model: profile.model,
      baseUrl: profile.useDefaultUrl ? undefined : (fullProfile?.baseUrl),
      useDefaultUrl: profile.useDefaultUrl,
      profileId,
    });
    if (result.status && result.testedAt) {
      await this.deps.configService.updateProfileTestStatus(profileId, result.status, result.testedAt);
    }
    return result;
  }

  /** Test a profile's connection and update its status. */
  async testProfile(profileId: string): Promise<void> {
    const profiles = await this.deps.configService.getProfileRows();
    const profile = profiles.find((p) => p.profileId === profileId);
    if (!profile) {
      this.deps.postMessage({ type: "profileTested", profileId, success: false, error: "Profile not found" });
      return;
    }
    this.deps.postMessage({ type: "profileTestStarted", profileId });
    const fullProfile = await this.deps.configService.getProfileById(profileId);
    const result = await this.probeProfile(profileId, profile, fullProfile);
    // SA4E-454 dot 8.3.1: a profile turning "connected" joins the Chat picker —
    // refresh it now (command registered by ChatPanelProvider), no IDE reload.
    if (result.status === "connected") {
      try { void vscode.commands.executeCommand("sdlcAgents.refreshChatModels"); }
      catch { /* the chat panel may not exist yet — non-fatal */ }
    }
    this.deps.postMessage({ type: "profileTested", ...result });
    await this.deps.sendProfiles();
  }

  /** Send grouped model picker data (connected profiles only). */
  async sendModelPickerGroups(): Promise<void> {
    const groups = await this.deps.configService.getModelPickerGroups();
    this.deps.postMessage({ type: "modelPickerGroups", groups });
  }
}
