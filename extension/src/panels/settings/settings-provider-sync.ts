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
import { readLlmApiKey, llmSecretKey } from "../../config/llm-secret-keys";
import { getProviderDef } from "../../mcp/providers/provider-registry";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import { PROVIDER_BASE_URL_KEYS } from "../../models/LlmProviderConfig";
import type { ProviderConfigService } from "../../services/ProviderConfigService";
import { isValidProfileId, isValidProvider } from "../../shared/types/llm-profile";

const LOCAL_PROVIDERS = new Set(["lmstudio", "ollama", "onnx", "llamacpp", "vllm", "kiro"]);

/** Options of a flat sync (dot 8.3.1: chosen model + secret-aware key sync). */
export interface SyncFlatOptions {
  /** The model the user CHOSE — wins over the profile's saved model. */
  chosenModel?: string;
  secrets?: vscode.SecretStorage;
  /** The profile id being activated (for the profile-key → flat-key copy). */
  profileId?: string;
}

/**
 * Copy a profile-stored key (`sdlcAgents.<profileId>ApiKey`) onto the flat
 * provider key so EVERY runtime reader (readLlmApiKey(secrets, providerId))
 * works immediately — dot 8.3.1 (profileId ≠ providerId would otherwise leave
 * the runtime with PI_CREDENTIALS_MISSING).
 */
async function syncProfileKeyToFlat(prof: { provider: string }, opts: SyncFlatOptions): Promise<void> {
  const { secrets, profileId } = opts;
  if (!secrets || !profileId || profileId === prof.provider) return;
  const profileKey = await readLlmApiKey(secrets, profileId);
  if (!profileKey) return;
  try { await secrets.store(llmSecretKey(prof.provider), profileKey); }
  catch { /* fail-safe: a key copy must never break the activation */ }
}

/**
 * Write a custom baseUrl — ONLY to a REGISTERED key. The old
 * `llm.<provider>.baseUrl` crashed Kiro/Antigravity for unregistered ids
 * (nvidia/other/llamacpp); those fall back to the generic `llmBaseUrl` (dot 8.3.1).
 */
async function writeBaseUrl(prof: { provider: string; baseUrl?: string; useDefaultUrl: boolean }): Promise<void> {
  if (prof.useDefaultUrl || !prof.baseUrl) return;
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  const key = PROVIDER_BASE_URL_KEYS[prof.provider];
  try {
    await config.update(key || "llmBaseUrl", prof.baseUrl, vscode.ConfigurationTarget.Global);
  } catch { /* fail-safe: an unregistered key must never break the sync */ }
}

/** Write the flat llm.provider / llm.model keys from a profile row. */
async function writeFlatKeys(
  prof: { provider: string; model: string; baseUrl?: string; useDefaultUrl: boolean },
  opts: SyncFlatOptions,
): Promise<void> {
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  const current = getSetting<string>("llm.provider", "llm.provider", "");
  const currentModel = getSetting<string>("llm.model", "llm.model", "");
  // dot 8.3.1: the CHosen model wins — picking meta/llama-3.3-70b inside the
  // nvidia profile must NOT snap llm.model back to the saved nemotron model.
  const chosen = (opts.chosenModel && opts.chosenModel.trim()) || prof.model;
  const targetModel = chosen === "auto" ? "" : chosen;
  if (current !== prof.provider) {
    await config.update("llm.provider", prof.provider, vscode.ConfigurationTarget.Global);
  }
  if (currentModel !== targetModel) {
    await config.update("llm.model", targetModel || undefined, vscode.ConfigurationTarget.Global);
  }
  await writeBaseUrl(prof);
}

/** Sync the flat llm.* keys from a profile row (provider/model/baseUrl + key). */
export async function syncFlatFromProfile(
  prof: { provider: string; model: string; baseUrl?: string; useDefaultUrl: boolean },
  opts: SyncFlatOptions = {},
): Promise<void> {
  await writeFlatKeys(prof, opts);
  await syncProfileKeyToFlat(prof, opts);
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
