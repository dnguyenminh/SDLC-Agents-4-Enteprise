/**
 * SA4E-454 dot 8.3.1 — the FETCH half of the multi-provider model list, split
 * out of connected-providers-models.ts (the ≤200-line file standard). One
 * provider in → its live model list (or the OWN-catalog fallback) out; the
 * provider identity is stamped ONCE by toEntry.
 */
import { getProviderDef } from "../mcp/providers/provider-registry.js";
import { AVAILABLE_MODELS } from "./chat-models-catalog";
import { fetchGatewayModels } from "./chat-models-gateway";
import type { ChatModelEntry } from "./message-protocol";
import type { ProviderSource } from "./connected-providers-models";

const REMOTE_TIMEOUT_MS = 3000;
const LOCAL_TIMEOUT_MS = 1500;

/** True when a baseUrl points at a local gateway (127.0.0.1 / localhost / kiro). */
export function isLocalGatewayUrl(url?: string): boolean {
  const u = (url || "").toLowerCase();
  return u.includes("127.0.0.1") || u.includes("localhost") || u.includes("kiro");
}

/** A fetch that NEVER outlives its budget (null on timeout). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** Ollama: GET {baseUrl}/api/tags → the model entries. */
async function fetchOllama(baseUrl: string, timeout: number): Promise<ChatModelEntry[] | null> {
  const p = (async () => {
    const res = await fetch(`${baseUrl}/api/tags`);
    if (!res.ok) return null;
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    return (json.models ?? []).filter((m) => typeof m.name === "string" && m.name)
      .map((m) => ({ id: m.name as string, name: m.name as string }));
  })();
  return await withTimeout(p, timeout);
}

/**
 * Anthropic: a LOCAL gateway (kiro 127.0.0.1/anthropic) serves its OWN
 * /v1/models — fetch it for real; only the OFFICIAL URL uses the static
 * catalog (dot 8.3.1).
 */
async function fetchAnthropic(src: ProviderSource, base: string | undefined, auth: string | undefined, timeout: number): Promise<ChatModelEntry[] | null> {
  if (base && isLocalGatewayUrl(base)) {
    const gw = await withTimeout(fetchGatewayModels(base, auth), timeout);
    if (gw && gw.length > 0) return gw;
  }
  return AVAILABLE_MODELS.anthropic ?? null;
}

/** The live model list of ONE provider (null = unavailable). */
export async function fetchProviderModels(src: ProviderSource): Promise<ChatModelEntry[] | null> {
  const base = src.resolvedBaseUrl;
  const timeout = src.isLocal ? LOCAL_TIMEOUT_MS : REMOTE_TIMEOUT_MS;
  const auth = src.apiKey ? `Bearer ${src.apiKey}` : undefined;
  if (getProviderDef(src.providerId)?.apiType === "anthropic") return fetchAnthropic(src, base, auth, timeout);
  if (!base) return null;
  if (src.providerId === "ollama") return fetchOllama(base, timeout);
  return await withTimeout(fetchGatewayModels(base, auth), timeout);
}

/** Stamp a fetched/raw entry with the provider identity (label + ids). */
export function toEntry(raw: ChatModelEntry, src: ProviderSource): ChatModelEntry {
  const def = getProviderDef(src.providerId);
  return {
    ...raw,
    provider: src.label || def?.label || src.providerId,
    providerId: src.providerId,
    ...(src.profileId ? { profileId: src.profileId } : {}),
    ...(typeof raw.rateMultiplier === "number" ? { isFree: raw.rateMultiplier === 0 } : {}),
  };
}

/**
 * The fallback of ONE provider: own catalog + own configured model only (RAW —
 * the caller stamps the identity with toEntry ONCE; dot 8.3.1 fixes the
 * double-wrap).
 */
export function fallbackModels(src: ProviderSource): ChatModelEntry[] {
  const out = [...(AVAILABLE_MODELS[src.providerId] ?? [])];
  if (src.configuredModel && !out.some((m) => m.id === src.configuredModel)) {
    out.push({ id: src.configuredModel, name: src.configuredModel });
  }
  return out;
}
