/**
 * SA4E-454 dot 8.3 Muc 3 — the MULTI-PROVIDER model list of the Chat picker.
 *
 * The OLD ChatModelManager read ONE provider (llm.provider) and fell back to
 * AVAILABLE_MODELS.anthropic for unknown ids — the nvidia picker showed the
 * WHOLE Claude catalog under "nvidia". This module aggregates the models of
 * EVERY connected provider/profile (Promise.allSettled, deduped by
 * (profileId ?? providerId, baseUrl)):
 *   A. profiles in globalState with lastTestStatus "connected" + the active one;
 *   B. flat/registry providers: the active provider, every requiresApiKey
 *      provider with a key in SecretStorage (kiro only when active or
 *      llm.anthropic.baseUrl points local/kiro — anthropic+kiro SHARE the
 *      key), and local providers with a configured baseUrl.
 * Per provider: OpenAI-compatible → /v1/models, ollama → /api/tags,
 * anthropic → the static catalog. On failure the fallback is ONLY
 * AVAILABLE_MODELS[providerId] ?? [] + that provider's configuredModel —
 * models of ANOTHER provider are never mixed in.
 */
import * as vscode from "vscode";
import { getProviderDef, PROVIDER_REGISTRY } from "../mcp/providers/provider-registry.js";
import { readLlmApiKey } from "../config/llm-secret-keys.js";
import { getSetting } from "../config/settings-migration.js";
import { PROVIDER_BASE_URL_KEYS } from "../models/LlmProviderConfig.js";
import { fetchProviderModels, toEntry, fallbackModels } from "./connected-providers-fetch";
import type { ChatModelEntry } from "./message-protocol";

const PROFILES_KEY = "sdlcAgents.llm.profiles";
const ACTIVE_KEY = "sdlcAgents.llm.activeProfileId";
const LOCAL_PROVIDERS = new Set(["lmstudio", "ollama", "llamacpp", "vllm", "kiro"]);

/** One connected provider (a profile row or a flat/registry entry). */
export interface ProviderSource {
  providerId: string;
  label?: string;
  profileId?: string;
  /** The profile's CUSTOM baseUrl (when useDefaultUrl is false) — may be unset. */
  baseUrl?: string;
  /** dot 8.3.1: the RESOLVED baseUrl (custom → configured → registry) used to fetch. */
  resolvedBaseUrl?: string;
  apiKey?: string;
  configuredModel?: string;
  isActive: boolean;
  isLocal: boolean;
}

export interface ConnectedModelsResult {
  models: ChatModelEntry[];
  selectedProfileId?: string;
}

/** Source A: connected profiles + the active profile. */
function profileSources(profiles: any[], activeId: string, activeProviderId: string): ProviderSource[] {
  const out: ProviderSource[] = [];
  for (const p of profiles) {
    const isActive = p.id === activeId;
    // SA4E-454 dot 8.3.2: a LOCAL provider profile (lmstudio/ollama/…) is
    // included even without a "connected" Test — the live /v1/models fetch
    // decides reachability (no second Test click needed to appear in the picker).
    const isLocal = LOCAL_PROVIDERS.has(p.provider);
    if (p.lastTestStatus !== "connected" && !isActive && !isLocal) continue;
    out.push({
      providerId: p.provider, label: p.label, profileId: p.id,
      baseUrl: p.useDefaultUrl ? undefined : (p.baseUrl || undefined),
      configuredModel: p.model, isActive, isLocal,
    });
  }
  if (activeId && !out.some((s) => s.profileId === activeId)) {
    const p = profiles.find((x) => x.id === activeId);
    if (p) out.unshift({ providerId: p.provider, label: p.label, profileId: p.id, baseUrl: p.useDefaultUrl ? undefined : (p.baseUrl || undefined), configuredModel: p.model, isActive: true, isLocal: LOCAL_PROVIDERS.has(p.provider) });
  }
  void activeProviderId;
  return out;
}

/** The flat base-URL configured for a provider (dotted key → legacy → ""). */
function configuredBaseUrl(providerId: string): string {
  const key = PROVIDER_BASE_URL_KEYS[providerId];
  return key ? getSetting<string>(key, key, "") || "" : "";
}

/** True when llm.anthropic.baseUrl points at a local/kiro endpoint. */
function anthropicPointsLocalOrKiro(): boolean {
  const url = configuredBaseUrl("anthropic").toLowerCase();
  return url.includes("127.0.0.1") || url.includes("localhost") || url.includes("kiro");
}

/** Should a keyed registry provider be included? (kiro shares the anthropic key). */
async function keyedProviderIncluded(def: { id: string; requiresApiKey: boolean }, secrets?: vscode.SecretStorage): Promise<boolean> {
  if (!def.requiresApiKey || !secrets) return false;
  const key = await readLlmApiKey(secrets, def.id);
  if (!key) return false;
  return def.id !== "kiro" || anthropicPointsLocalOrKiro();
}

/** Build ONE flat source — ONLY the active provider carries the flat llm.model. */
function makeFlatSource(id: string, baseUrl: string | undefined, activeProviderId: string): ProviderSource {
  // dot 8.3.1: stamping llm.model onto every flat provider pasted
  // `nvidia/nemotron-…` into the DeepSeek / OpenAI / OpenRouter fallback groups.
  const configuredModel = id === activeProviderId
    ? (getSetting<string>("llm.model", "llm.model", "") || undefined) : undefined;
  return { providerId: id, baseUrl: baseUrl || undefined, isActive: id === activeProviderId, isLocal: LOCAL_PROVIDERS.has(id), configuredModel };
}

/** The flat source of ONE registry def (null = not included). */
async function flatSourceForDef(def: { id: string; requiresApiKey: boolean }, activeProviderId: string, secrets?: vscode.SecretStorage): Promise<ProviderSource | null> {
  if (def.id === activeProviderId) return null;
  if (LOCAL_PROVIDERS.has(def.id)) {
    const url = configuredBaseUrl(def.id);
    return url ? makeFlatSource(def.id, url, activeProviderId) : null;
  }
  return (await keyedProviderIncluded(def, secrets)) ? makeFlatSource(def.id, undefined, activeProviderId) : null;
}

/** Source B: the active provider + keyed registry providers + local servers. */
async function flatSources(activeProviderId: string, secrets: vscode.SecretStorage | undefined): Promise<ProviderSource[]> {
  const out: ProviderSource[] = [];
  const seen = new Set<string>();
  const add = (src: ProviderSource) => { if (!seen.has(src.providerId)) { seen.add(src.providerId); out.push(src); } };
  add(makeFlatSource(activeProviderId, undefined, activeProviderId));
  for (const def of PROVIDER_REGISTRY) {
    const src = await flatSourceForDef(def, activeProviderId, secrets);
    if (src) add(src);
  }
  return out;
}

/**
 * SA4E-454 dot 8.3.1: resolve the FULL baseUrl + apiKey for EVERY source BEFORE
 * fetching — a profile with useDefaultUrl and every keyed registry provider
 * (nvidia/openrouter/deepseek/…) then reach /v1/models with a real Bearer key.
 * baseUrl: custom → configured flat key → registry default. apiKey: profile key
 * → flat provider key.
 */
async function resolveSources(sources: ProviderSource[], secrets?: vscode.SecretStorage): Promise<ProviderSource[]> {
  for (const src of sources) {
    src.resolvedBaseUrl = src.baseUrl
      || configuredBaseUrl(src.providerId)
      || getProviderDef(src.providerId)?.baseUrl
      || undefined;
    if (secrets) {
      const profileKey = src.profileId ? await readLlmApiKey(secrets, src.profileId) : undefined;
      src.apiKey = profileKey ?? (await readLlmApiKey(secrets, src.providerId));
    }
  }
  return sources;
}

/**
 * Dedup by (profileId ?? providerId, resolvedBaseUrl) — active first. dot 8.3.1:
 * a flat source is DROPPED when a profile already covers the same
 * (providerId, resolvedBaseUrl), so `nv-custom` (provider nvidia) + the flat
 * nvidia entry never render two "Nvidia" groups.
 */
function dedupeSources(sources: ProviderSource[]): ProviderSource[] {
  const byKey = new Map<string, ProviderSource>();
  const profileCoverage = new Set<string>();
  for (const s of sources) {
    const bu = s.resolvedBaseUrl ?? "";
    const coverKey = `${s.providerId}|${bu}`;
    if (s.profileId) {
      profileCoverage.add(coverKey);
    } else if (profileCoverage.has(coverKey)) {
      continue;
    }
    const key = `${s.profileId ?? s.providerId}|${bu}`;
    if (!byKey.has(key)) byKey.set(key, s);
  }
  return [...byKey.values()].sort((a, b) => Number(b.isActive) - Number(a.isActive));
}

/** Aggregate the model list of EVERY connected provider/profile. */
export async function collectConnectedModels(opts: {
  secrets?: vscode.SecretStorage;
  globalState?: vscode.Memento;
}): Promise<ConnectedModelsResult> {
  const profiles = (opts.globalState?.get<any[]>(PROFILES_KEY, []) ?? []) as any[];
  const activeId = opts.globalState?.get<string>(ACTIVE_KEY) || "";
  const activeProviderId = getSetting<string>("llm.provider", "llm.provider", "anthropic") || "anthropic";
  const sources = dedupeSources(await resolveSources([
    ...profileSources(profiles, activeId, activeProviderId),
    ...(await flatSources(activeProviderId, opts.secrets)),
  ], opts.secrets));
  const results = await Promise.allSettled(sources.map(async (src) => {
    const fetched = await fetchProviderModels(src);
    const models = (fetched && fetched.length > 0 ? fetched : fallbackModels(src)).map((m) => toEntry(m, src));
    return { src, models };
  }));
  const models: ChatModelEntry[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") models.push(...r.value.models);
  }
  const activeProfile = results.find((r) => r.status === "fulfilled" && r.value.src.isActive && r.value.src.profileId);
  const selectedProfileId = activeProfile?.status === "fulfilled" ? activeProfile.value.src.profileId : undefined;
  return { models, selectedProfileId };
}
