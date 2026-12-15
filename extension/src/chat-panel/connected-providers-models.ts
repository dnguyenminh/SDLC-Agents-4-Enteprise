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
import { AVAILABLE_MODELS } from "./chat-models-catalog";
import { fetchGatewayModels } from "./chat-models-gateway";
import { readLlmApiKey } from "../config/llm-secret-keys.js";
import { getSetting } from "../config/settings-migration.js";
import { PROVIDER_BASE_URL_KEYS } from "../models/LlmProviderConfig.js";
import type { ChatModelEntry } from "./message-protocol";

const PROFILES_KEY = "sdlcAgents.llm.profiles";
const ACTIVE_KEY = "sdlcAgents.llm.activeProfileId";
const REMOTE_TIMEOUT_MS = 3000;
const LOCAL_TIMEOUT_MS = 1500;
const LOCAL_PROVIDERS = new Set(["lmstudio", "ollama", "llamacpp", "vllm", "kiro"]);

/** One connected provider (a profile row or a flat/registry entry). */
interface ProviderSource {
  providerId: string;
  label?: string;
  profileId?: string;
  baseUrl?: string;
  apiKey?: string;
  configuredModel?: string;
  isActive: boolean;
  isLocal: boolean;
}

export interface ConnectedModelsResult {
  models: ChatModelEntry[];
  selectedProfileId?: string;
}

/** A fetch that NEVER outlives its budget (null on timeout). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** The live model list of ONE provider (null = unavailable). */
async function fetchProviderModels(src: ProviderSource): Promise<ChatModelEntry[] | null> {
  if (getProviderDef(src.providerId)?.apiType === "anthropic") return AVAILABLE_MODELS.anthropic ?? null;
  if (!src.baseUrl) return null;
  const timeout = src.isLocal ? LOCAL_TIMEOUT_MS : REMOTE_TIMEOUT_MS;
  if (src.providerId === "ollama") {
    const p = (async () => {
      const res = await fetch(`${src.baseUrl}/api/tags`);
      if (!res.ok) return null;
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      return (json.models ?? []).filter((m) => typeof m.name === "string" && m.name)
        .map((m) => ({ id: m.name as string, name: m.name as string }));
    })();
    return await withTimeout(p, timeout);
  }
  const auth = src.apiKey ? `Bearer ${src.apiKey}` : undefined;
  return await withTimeout(fetchGatewayModels(src.baseUrl, auth), timeout);
}

/** Stamp a fetched/raw entry with the provider identity (label + ids). */
function toEntry(raw: ChatModelEntry, src: ProviderSource): ChatModelEntry {
  const def = getProviderDef(src.providerId);
  return {
    ...raw,
    provider: src.label || def?.label || src.providerId,
    providerId: src.providerId,
    ...(src.profileId ? { profileId: src.profileId } : {}),
    ...(typeof raw.rateMultiplier === "number" ? { isFree: raw.rateMultiplier === 0 } : {}),
  };
}

/** The fallback of ONE provider: own catalog + own configured model only. */
function fallbackModels(src: ProviderSource): ChatModelEntry[] {
  const out = (AVAILABLE_MODELS[src.providerId] ?? []).map((m) => toEntry(m, src));
  if (src.configuredModel && !out.some((m) => m.id === src.configuredModel)) {
    out.push(toEntry({ id: src.configuredModel, name: src.configuredModel }, src));
  }
  return out;
}

/** Source A: connected profiles + the active profile. */
function profileSources(profiles: any[], activeId: string, activeProviderId: string): ProviderSource[] {
  const out: ProviderSource[] = [];
  for (const p of profiles) {
    const isActive = p.id === activeId;
    if (p.lastTestStatus !== "connected" && !isActive) continue;
    out.push({
      providerId: p.provider, label: p.label, profileId: p.id,
      baseUrl: p.useDefaultUrl ? undefined : (p.baseUrl || undefined),
      configuredModel: p.model, isActive, isLocal: LOCAL_PROVIDERS.has(p.provider),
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

/** Source B: the active provider + keyed registry providers + local servers. */
async function flatSources(activeProviderId: string, secrets: vscode.SecretStorage | undefined): Promise<ProviderSource[]> {
  const out: ProviderSource[] = [];
  const seen = new Set<string>();
  const push = (id: string, baseUrl?: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ providerId: id, baseUrl: baseUrl || undefined, isActive: id === activeProviderId, isLocal: LOCAL_PROVIDERS.has(id), configuredModel: getSetting<string>("llm.model", "llm.model", "") || undefined });
  };
  push(activeProviderId);
  for (const def of PROVIDER_REGISTRY) {
    if (def.id === activeProviderId) continue;
    if (LOCAL_PROVIDERS.has(def.id)) {
      const url = configuredBaseUrl(def.id);
      if (url) push(def.id, url);
    } else if (await keyedProviderIncluded(def, secrets)) {
      push(def.id);
    }
  }
  return out;
}

/** Dedup by (profileId ?? providerId, baseUrl) — active first. */
function dedupeSources(sources: ProviderSource[]): ProviderSource[] {
  const byKey = new Map<string, ProviderSource>();
  for (const s of sources) {
    const key = `${s.profileId ?? s.providerId}|${s.baseUrl ?? ""}`;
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
  const sources = dedupeSources([
    ...profileSources(profiles, activeId, activeProviderId),
    ...(await flatSources(activeProviderId, opts.secrets)),
  ]);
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
