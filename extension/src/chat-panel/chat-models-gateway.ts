/**
 * Chat Panel Model Catalog — KSA-237 (dynamic half).
 *
 * Fetches the model list from an Anthropic-compatible gateway (`{baseUrl}/v1/models`)
 * and maps it onto the Chat Panel model entries.
 *
 * Split out of `chat-models.ts` so that file stays inside the repo size gate
 * (≤ 200 lines / ≤ 20 SLOC per function); `chat-models.ts` re-exports the API.
 */

import type { ChatModelEntry } from "./message-protocol";
import { mergeLmStudioContextWindows } from "./lmstudio-context-merge";
import { servedCtxFromArgs } from "../mcp/providers/openai-model-detect";

/** The raw `/v1/models` entry shape an OpenAI-compatible gateway may carry. */
export interface GatewayModelEntry {
  id?: string;
  display_name?: string;
  name?: string;
  description?: string;
  rate_multiplier?: number;
  context_length?: number;
  max_context_length?: number;
  loaded_context_length?: number;
  meta?: { n_ctx?: number };
  // SA4E-454 dot 8.4.1 Muc 2: llama-server reports the launch args under `status`
  // (value: "loaded"|"unloaded"|"loading", args: ["--ctx-size", "65536", ...]).
  status?: { value?: string; args?: string[] };
  // CHAT-LOOP-CONT: gateway may report max output tokens under various field names
  max_output_tokens?: number;
  max_completion_tokens?: number;
  max_tokens?: number;
}

/** The gateway request timeout (never relaxed). */
const FETCH_TIMEOUT_MS = 5000;

/** The `/v1/models` URL of an Anthropic-compatible gateway. */
function modelsUrlOf(cleanBase: string): string {
  return cleanBase.endsWith("/v1") ? `${cleanBase}/models` : `${cleanBase}/v1/models`;
}

/** The request headers (the gateway may require the API key). */
function headersOf(authHeader?: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authHeader) { headers["Authorization"] = authHeader; }
  return headers;
}

/** GET the model list with the gateway auth (5 s timeout, never relaxed). */
async function fetchModels(url: string, headers: Record<string, string>): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { method: "GET", headers, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * The context window the gateway is SERVING right now.
 *
 * Priority (SA4E-445 HM7): llama.cpp reports `context_length` = `n_ctx_train`
 * (the TRAIN window, e.g. 262144) while `meta.n_ctx` = the real per-slot
 * SERVED limit (e.g. 16384 — the value its own HTTP 400 quotes). The served
 * window must win, so `meta.n_ctx` is read BEFORE `context_length`.
 * LM Studio / vLLM / OpenRouter expose no `meta.n_ctx`, so their behaviour is
 * unchanged.
 */
export function gatewayContextWindow(m: GatewayModelEntry): number | undefined {
  if (typeof m.loaded_context_length === "number" && m.loaded_context_length > 0) return m.loaded_context_length;
  if (typeof m.max_context_length === "number" && m.max_context_length > 0) return m.max_context_length;
  if (typeof m.meta?.n_ctx === "number" && m.meta.n_ctx > 0) return m.meta.n_ctx;
  // SA4E-454 dot 8.4.1 Muc 2: an "unloaded"/"loading" llama-server model carries
  // ONLY the launch args — `--ctx-size / --parallel` is the real per-slot window.
  // Read BEFORE `context_length`, which llama-server sets to n_ctx_train
  // (e.g. 262144) and would overstate the served window.
  const served = servedCtxFromArgs(m.status?.args);
  if (served !== undefined) return served;
  if (typeof m.context_length === "number" && m.context_length > 0) return m.context_length;
  return undefined;
}

/** The max OUTPUT tokens the gateway reports (under several field names). */
function maxOutputTokensOf(m: GatewayModelEntry): number | undefined {
  const raw = m.max_output_tokens ?? m.max_completion_tokens ?? m.max_tokens;
  return typeof raw === "number" && raw > 0 ? raw : undefined;
}

/** Map one raw gateway entry → the Chat Panel model entry. */
function toChatModelEntry(m: GatewayModelEntry): ChatModelEntry {
  const entry: ChatModelEntry = {
    id: m.id as string,
    name: m.display_name || m.name || (m.id as string),
  };
  // KSA-237: carry description + rate_multiplier for rich dropdown rendering
  if (typeof m.description === "string" && m.description.trim()) {
    entry.description = m.description.trim();
  }
  if (typeof m.rate_multiplier === "number") {
    entry.rateMultiplier = m.rate_multiplier;
  }
  const contextWindow = gatewayContextWindow(m);
  if (contextWindow) {
    entry.contextWindow = contextWindow;
  }
  const maxOutputTokens = maxOutputTokensOf(m);
  if (maxOutputTokens) {
    entry.maxOutputTokens = maxOutputTokens;
  }
  return entry;
}

/** Parse the gateway envelope → the Chat Panel model list. */
function parseGatewayModels(json: unknown): ChatModelEntry[] {
  const data = (json as { data?: GatewayModelEntry[] })?.data;
  const list = Array.isArray(data) ? data : [];
  return list
    .filter((m) => typeof m?.id === "string" && m.id.length > 0)
    .map(toChatModelEntry);
}

/**
 * Fetch the model list from an Anthropic-compatible gateway (`{baseUrl}/v1/models`).
 * `baseUrl` is the configured gateway base URL (e.g. http://127.0.0.1:8990/anthropic).
 * `authHeader` — optional Authorization header; gateways requiring auth return
 * 401 on /v1/models without a key (SA4E-289 PI-GATEWAY-MODEL-FIX: fetch WITH the key).
 * Returns the parsed model entries, or null on any failure so the caller can
 * fall back to the static catalog.
 */
export async function fetchGatewayModels(baseUrl: string, authHeader?: string): Promise<ChatModelEntry[] | null> {
  if (!baseUrl) {
    return null;
  }
  const cleanBase = baseUrl.replace(/\/$/, "");
  try {
    const headers = headersOf(authHeader);
    const response = await fetchModels(modelsUrlOf(cleanBase), headers);
    if (!response.ok) {
      return null;
    }
    const models = parseGatewayModels(await response.json());
    // SA4E-445 W8: LM Studio /v1/models omits loaded_context_length — fill from /api/v0/models.
    await mergeLmStudioContextWindows(models, cleanBase, headers);
    return models.length > 0 ? models : null;
  } catch (err) {
    console.debug("[chat-models] fetchGatewayModels failed: " + (err as Error).message);
    return null;
  }
}
