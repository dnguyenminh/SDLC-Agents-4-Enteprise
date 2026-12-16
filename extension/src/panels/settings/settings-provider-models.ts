/**
 * SA4E-454 dot 8.3 Muc 2 — the model-list fetch of the Edit Provider modal.
 *
 * The modal's Model combobox must fetch /v1/models from the server the user is
 * CONFIGURING RIGHT NOW (the typed Base URL + the TYPED key), for EVERY
 * registry provider — nvidia/openrouter/lmstudio/ollama included. The old path
 * (ProviderConfigService.getModels) read the key from SECRET_KEYS (4 keys only)
 * and returned the anthropic fallback for unknown providers.
 */
import { fetchGatewayModels } from "../../chat-panel/chat-models-gateway";
import { AVAILABLE_MODELS } from "../../chat-panel/chat-models-catalog";
import { getProviderDef } from "../../mcp/providers/provider-registry";
import type { ChatModelEntry } from "../../chat-panel/message-protocol";

const FETCH_TIMEOUT_MS = 5000;

/** The baseUrl a modal fetch resolves to (explicit → registry default). */
export function resolveModalBaseUrl(provider: string, baseUrl?: string): string | undefined {
  const explicit = (baseUrl || "").trim();
  if (explicit) return explicit;
  return getProviderDef(provider)?.baseUrl || undefined;
}

/** SA4E-454 dot 8.3.1: a local gateway URL (127.0.0.1 / localhost / kiro). */
function isLocalGatewayUrl(url?: string): boolean {
  const u = (url || "").toLowerCase();
  return u.includes("127.0.0.1") || u.includes("localhost") || u.includes("kiro");
}

/** Ollama: GET {baseUrl}/api/tags → the model entries. */
async function fetchOllamaModels(baseUrl: string): Promise<ChatModelEntry[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/tags`, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { models?: Array<{ name?: string }> };
    const list = (json.models ?? []).filter((m) => typeof m.name === "string" && m.name);
    return list.map((m) => ({ id: m.name as string, name: m.name as string }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The live model list of ONE provider for the modal combobox:
 * ollama → /api/tags; anthropic official → the static catalog; everything
 * else → /v1/models with the typed key. null on any failure.
 */
export async function fetchProviderModelsFor(
  provider: string, baseUrl?: string, apiKey?: string,
): Promise<ChatModelEntry[] | null> {
  const def = getProviderDef(provider);
  if (!def) return null;
  if (def.apiType === "ollama") {
    const url = resolveModalBaseUrl(provider, baseUrl);
    return url ? fetchOllamaModels(url) : null;
  }
  const url = resolveModalBaseUrl(provider, baseUrl);
  const auth = apiKey ? `Bearer ${apiKey}` : undefined;
  // SA4E-454 dot 8.3.1: anthropic on a LOCAL gateway (kiro) serves its own
  // /v1/models — fetch for real; only the official URL uses the static catalog.
  if (def.apiType === "anthropic") {
    if (url && isLocalGatewayUrl(url)) {
      const gw = await fetchGatewayModels(url, auth);
      if (gw && gw.length > 0) return gw;
    }
    return AVAILABLE_MODELS.anthropic ?? null;
  }
  if (!url) return null;
  return fetchGatewayModels(url, auth);
}
