/**
 * ProfileSettingsHandler — LLM profile management messages for the Settings panel
 * (SA4E-389 CRUD/test/active; SA4E-454 dot 8.3: full-registry provider validity +
 * the modal/test/save-all ops live in ProfileSettingsHandlerOps).
 */

import * as vscode from "vscode";
import { ProviderConfigService } from "../../../services/ProviderConfigService";
import { LlmTestService } from "../../../services/LlmTestService";
import { isValidProvider } from "../../../shared/types/llm-profile.js";
import { readLlmApiKey } from "../../../config/llm-secret-keys.js";
import { ProfileSettingsHandlerOps } from "./ProfileSettingsHandlerOps";
// dot 8.3: 2-way sync (active mutation → flat llm.* keys) + first-open seed.
import { syncFlatFromProfile, ensureSeedProfile } from "../settings-provider-sync";

export class ProfileSettingsHandler {
  private readonly ops: ProfileSettingsHandlerOps;
  /** The CRUD route map (SA4E-454 dot 8.3: handle() stays ≤20 SLOC). */
  private readonly routes: Map<string, (msg: any) => Promise<void>>;

  constructor(
    private readonly configService: ProviderConfigService,
    private readonly llmTestService: LlmTestService,
    private readonly postMessage: (msg: any) => void,
    private readonly secrets?: vscode.SecretStorage,
  ) {
    this.ops = new ProfileSettingsHandlerOps({
      configService, llmTestService, postMessage,
      sendProfiles: () => this.sendProfiles(),
      secrets,
    });
    this.routes = new Map([
      ["getProfiles", () => this.sendProfiles()],
      ["addProfile", (m: any) => this.addProfile(m.payload)],
      ["editProfile", (m: any) => this.editProfile(m.profileId, m.payload)],
      ["deleteProfile", (m: any) => this.deleteProfile(m.profileId)],
      ["setActiveProfile", (m: any) => this.setActiveProfile(m.profileId)],
      // SA4E-390 Edit Provider modal: single Save routes to add or edit by id.
      ["saveProfile", (m: any) => this.saveProfile(m.payload)],
    ]);
  }

  /** Handle incoming profile-related messages. Returns true if handled. */
  async handle(msg: any): Promise<boolean> {
    if (msg.type === "getProfiles") await ensureSeedProfile(this.configService, this.secrets);
    const route = this.routes.get(msg.type);
    if (route) { await route(msg); return true; }
    return await this.ops.handle(msg);
  }

  /** dot 8.3: after an ACTIVE mutation rewrite the flat llm.* keys (no snap-back). */
  private async syncIfActive(profileId: string, becameActive: boolean): Promise<void> {
    const active = await this.configService.getActiveProfileRow();
    if (!becameActive && active?.profileId !== profileId) return;
    const prof = await this.configService.getProfileById(profileId);
    // dot 8.3.2 P2: pass the profile id so a profile-stored key is copied to flat.
    if (prof) await syncFlatFromProfile(prof, { secrets: this.secrets, profileId });
  }

  /**
   * SA4E-390: the Edit Provider modal has a single Save button. Route to
   * editProfile when the id already exists, otherwise addProfile — the
   * webview does not track which mode it is in at the handler boundary.
   */
  private async saveProfile(payload: {
    id: string;
    label: string;
    provider: string;
    baseUrl?: string;
    model: string;
    useDefaultUrl: boolean;
    apiKey?: string;
    lastTestStatus?: string;
    lastTestedAt?: number;
  }): Promise<void> {
    const existing = await this.configService.getProfileRows();
    if (existing.some((p) => p.profileId === payload.id)) {
      await this.editProfile(payload.id, payload);
    } else {
      await this.addProfile(payload);
    }
  }

  /** Send the profile list + active id (dot 8.3: real per-row key state). */
  private async sendProfiles(): Promise<void> {
    const profiles = await this.configService.getProfileRows();
    const activeProfile = await this.configService.getActiveProfileRow();
    const enriched = await Promise.all(profiles.map((p) => this.rowWithKeyState(p)));
    this.postMessage({ type: "profiles", profiles: enriched, activeProfileId: activeProfile?.profileId });
  }

  /** The row enriched with the real hasApiKey state (never logs the key). */
  private async rowWithKeyState(row: any): Promise<any> {
    if (!this.secrets) return row;
    const profileKey = await readLlmApiKey(this.secrets, row.profileId);
    const flatKey = profileKey ? undefined : await readLlmApiKey(this.secrets, row.provider);
    return { ...row, hasApiKey: !!(profileKey || flatKey) };
  }

  /** dot 8.3.2: keep the modal's just-tested "connected" status on save. */
  private async keepConnectedStatus(profileId: string, payload: { lastTestStatus?: string; lastTestedAt?: number }): Promise<void> {
    if (payload.lastTestStatus !== "connected") return;
    await this.configService.updateProfileTestStatus(profileId, "connected", payload.lastTestedAt ?? Date.now());
  }

  /** Add a new profile. */
  private async addProfile(payload: {
    id: string;
    label: string;
    provider: string;
    baseUrl?: string;
    model: string;
    useDefaultUrl: boolean;
    apiKey?: string;
    lastTestStatus?: string;
    lastTestedAt?: number;
  }): Promise<void> {
    if (!isValidProvider(payload.provider)) {
      this.postMessage({ type: "profileAdded", success: false, error: `Unknown provider: ${payload.provider}` });
      return;
    }
    const result = await this.configService.addProfile(payload);
    this.postMessage({ type: "profileAdded", ...result });
    if (result.success) {
      await this.keepConnectedStatus(payload.id, payload);
      // The FIRST profile auto-activates (ProviderConfigService) — sync flat.
      await this.syncIfActive(payload.id, result.activeProfileId === payload.id);
      this.refreshChatModels();
      await this.sendProfiles();
    }
  }

  /** Edit an existing profile. */
  private async editProfile(profileId: string, payload: {
    label?: string;
    provider?: string;
    baseUrl?: string;
    model?: string;
    useDefaultUrl?: boolean;
    apiKey?: string;
    lastTestStatus?: string;
    lastTestedAt?: number;
  }): Promise<void> {
    // Validate provider if provided (SA4E-454 dot 8.3 Muc 1: full PROVIDER_REGISTRY)
    if (payload.provider && !isValidProvider(payload.provider)) {
      this.postMessage({ type: "profileEdited", success: false, error: `Unknown provider: ${payload.provider}` });
      return;
    }
    const updates: any = {};
    if (payload.label !== undefined) updates.label = payload.label;
    if (payload.provider !== undefined) updates.provider = payload.provider;
    if (payload.model !== undefined) updates.model = payload.model;
    if (payload.useDefaultUrl !== undefined) updates.useDefaultUrl = payload.useDefaultUrl;
    if (payload.baseUrl !== undefined) updates.baseUrl = payload.baseUrl;
    if (payload.apiKey !== undefined) updates.apiKey = payload.apiKey;
    const result = await this.configService.editProfile(profileId, updates);
    this.postMessage({ type: "profileEdited", ...result });
    if (result.success) {
      await this.keepConnectedStatus(profileId, payload);
      await this.syncIfActive(profileId, false);
      this.refreshChatModels();
      await this.sendProfiles();
    }
  }

  /** Delete a profile. */
  private async deleteProfile(profileId: string): Promise<void> {
    const result = await this.configService.deleteProfile(profileId);
    this.postMessage({ type: "profileDeleted", ...result });
    if (result.success) {
      // dot 8.3.1: deleteProfile repoints active — re-sync the NEW row (dot 8.3.2
      // P2: carry its profile id so the key is copied).
      const active = await this.configService.getActiveProfileRow();
      if (active) {
        const prof = await this.configService.getProfileById(active.profileId);
        if (prof) await syncFlatFromProfile(prof, { secrets: this.secrets, profileId: active.profileId });
      }
      this.refreshChatModels();
      await this.sendProfiles();
    }
  }

  /** Set the active profile (dot 8.3: activating rewrites the flat keys). */
  private async setActiveProfile(profileId: string): Promise<void> {
    const result = await this.configService.setActiveProfile(profileId);
    this.postMessage({ type: "activeProfileSet", ...result });
    if (result.success) {
      await this.syncIfActive(profileId, true);
      this.refreshChatModels();
      await this.sendProfiles();
    }
  }

  /** dot 8.3.1: refresh the Chat Model Picker after a mutation — no IDE reload. */
  private refreshChatModels(): void {
    try { void vscode.commands.executeCommand("sdlcAgents.refreshChatModels"); }
    catch { /* the chat panel may not exist yet — non-fatal */ }
  }
}
