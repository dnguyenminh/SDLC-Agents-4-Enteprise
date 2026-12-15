/**
 * SA4E-454 dot 8.3 Muc 2 — the 2-WAY sync between the profile store and the
 * flat `sdlcAgents.llm.*` settings.
 *
 * Why: `getCurrentState()` derives provider/model from the ACTIVE profile —
 * when the flat config (or an explicit chat:setModel pick) said something
 * else, the panel snapped BACK to the old profile. Every profile mutation
 * that becomes active therefore syncs the flat keys; the existing
 * onDidChangeConfiguration listener (config-change.ts) then refreshes the
 * ChatModelManager + evicts the cached SessionHost — no IDE reload.
 *
 * It also SEEDS Profile #1 on the first Settings open when the user already
 * configured a flat provider (+ key or a local provider) but has no profiles.
 */
import * as vscode from "vscode";
import { getSetting } from "../../config/settings-migration";
import { readLlmApiKey } from "../../config/llm-secret-keys";
import { getProviderDef } from "../../mcp/providers/provider-registry";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import type { ProviderConfigService } from "../../services/ProviderConfigService";
import { isValidProfileId, isValidProvider } from "../../shared/types/llm-profile";

const LOCAL_PROVIDERS = new Set(["lmstudio", "ollama", "onnx", "llamacpp", "vllm", "kiro"]);

/** Sync the flat llm.* keys from a profile row (provider/model/baseUrl). */
export async function syncFlatFromProfile(prof: {
  provider: string; model: string; baseUrl?: string; useDefaultUrl: boolean;
}): Promise<void> {
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  const current = getSetting<string>("llm.provider", "llm.provider", "");
  const currentModel = getSetting<string>("llm.model", "llm.model", "");
  const targetModel = prof.model === "auto" ? "" : prof.model;
  if (current !== prof.provider) {
    await config.update("llm.provider", prof.provider, vscode.ConfigurationTarget.Global);
  }
  if (currentModel !== targetModel) {
    await config.update("llm.model", targetModel || undefined, vscode.ConfigurationTarget.Global);
  }
  if (!prof.useDefaultUrl && prof.baseUrl) {
    const def = getProviderDef(prof.provider);
    if (def) {
      await config.update(`llm.${prof.provider}.baseUrl`, prof.baseUrl, vscode.ConfigurationTarget.Global);
    }
  }
  // The config event fires only when a value CHANGED — invalidate anyway so an
  // equal-value activation still re-reads on the next turn.
  invalidateProviderTurnConfigCache();
}

/** A seed-worthy flat provider: configured + (keyed or a local server). */
async function seedableFlatProvider(secrets: vscode.SecretStorage | undefined): Promise<{ provider: string; model: string } | null> {
  const provider = getSetting<string>("llm.provider", "llm.provider", "") || "";
  if (!provider || !isValidProvider(provider)) return null;
  const model = getSetting<string>("llm.model", "llm.model", "") || "";
  const hasKey = secrets ? !!(await readLlmApiKey(secrets, provider)) : false;
  if (!hasKey && !LOCAL_PROVIDERS.has(provider)) return null;
  return { provider, model };
}

/**
 * First-open seeding: profiles EMPTY + a configured flat provider ⇒ create
 * Profile #1 (auto-active — the FIRST profile always becomes active) from the
 * flat config, marked "connected" when it has a key or is a local server.
 */
export async function ensureSeedProfile(
  configService: ProviderConfigService, secrets: vscode.SecretStorage | undefined,
): Promise<void> {
  const existing = await configService.getProfileRows();
  if (existing.length > 0) return;
  const flat = await seedableFlatProvider(secrets);
  if (!flat) return;
  const id = isValidProfileId(flat.provider) ? flat.provider : `${flat.provider}-profile`;
  const label = getProviderDef(flat.provider)?.label || flat.provider;
  const result = await configService.addProfile({
    id, label, provider: flat.provider, model: flat.model || "auto",
    useDefaultUrl: true,
  });
  if (!result.success) return;
  await configService.updateProfileTestStatus(id, "connected");
  const prof = await configService.getProfileById(id);
  if (prof) await syncFlatFromProfile(prof);
}
