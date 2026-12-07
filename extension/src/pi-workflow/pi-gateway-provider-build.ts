/**
 * SA4E-445 lane D — gateway PROVIDER construction, split out of
 * pi-gateway-provider.ts to satisfy the 200-line/20-line size gate.
 * Re-exported from there, so every existing import keeps working.
 */
import { createProvider, envApiKeyAuth } from '@earendil-works/pi-ai';
import type { Provider } from '@earendil-works/pi-ai';
import { fetchGatewayModels } from '../chat-panel/chat-models.js';
import type { ChatModelEntry } from '../chat-panel/message-protocol.js';
import { debugLog } from '../debug-logger.js';
import {
  buildGatewayModels, isLocalEndpoint, LOCAL_DEFAULT_CONTEXT_WINDOW,
} from './pi-gateway-models.js';

/** Fetch the gateway's REAL /v1/models (needs the API key) unless preloaded. */
async function resolveRealModels(
  baseUrl: string,
  apiKey: string | undefined,
  preloadedModels?: ChatModelEntry[]
): Promise<ChatModelEntry[] | null | undefined> {
  const authHeader = apiKey ? `Bearer ${apiKey}` : undefined;
  return preloadedModels ?? (await fetchGatewayModels(baseUrl, authHeader));
}

/** Static OPENAI_MODELS catalog fallback, with local context-window default. */
async function fallbackOpenAiModels(providerId: string, baseUrl: string): Promise<never> {
  const { OPENAI_MODELS } = await import('@earendil-works/pi-ai/providers/openai.models');
  const fallbackCtx = isLocalEndpoint(providerId, baseUrl) ? LOCAL_DEFAULT_CONTEXT_WINDOW : undefined;
  debugLog('[GatewayProvider] Gateway models unavailable — falling back to static OPENAI_MODELS catalog.');
  return Object.values(OPENAI_MODELS).map((m: Record<string, unknown>) => ({
    ...m,
    baseUrl,
    api: 'openai-completions',
    ...(fallbackCtx ? { contextWindow: fallbackCtx } : {}),
  })) as never;
}

/** Anthropic branch: REAL gateway models, else the static ANTHROPIC_MODELS catalog. */
async function anthropicGatewayProvider(
  providerId: string,
  baseUrl: string,
  realModels: ChatModelEntry[] | null | undefined
): Promise<Provider> {
  const { anthropicMessagesApi } = await import('@earendil-works/pi-ai/api/anthropic-messages.lazy');
  let models;
  if (realModels && realModels.length > 0) {
    models = buildGatewayModels(realModels, providerId, baseUrl, 'anthropic-messages') as never;
    debugLog(`[GatewayProvider] Using ${realModels.length} REAL models from gateway (${baseUrl}).`);
  } else {
    const { ANTHROPIC_MODELS } = await import('@earendil-works/pi-ai/providers/anthropic.models');
    models = Object.values(ANTHROPIC_MODELS).map((m: Record<string, unknown>) => ({ ...m, baseUrl })) as never;
    debugLog('[GatewayProvider] Gateway models unavailable — falling back to static ANTHROPIC_MODELS catalog.');
  }
  return createProvider({
    id: providerId,
    name: `${providerId} (Gateway)`,
    baseUrl,
    auth: { apiKey: envApiKeyAuth('Anthropic API key', ['ANTHROPIC_API_KEY']) },
    models,
    api: anthropicMessagesApi() as never,
  });
}

/**
 * Default branch: OpenAI-compatible gateway (openai, lmstudio, openrouter, custom…).
 * ⛔ ROOT-CAUSE FIX (SA4E-289): OmniRoute and every OpenAI-compatible gateway serve
 * /v1/chat/completions, NOT /v1/responses — binding to openAIResponsesApi() produced
 * empty silent responses. Use Chat Completions; the model `api` tag MUST match.
 */
async function openAiGatewayProvider(
  providerId: string,
  baseUrl: string,
  realModels: ChatModelEntry[] | null | undefined
): Promise<Provider> {
  const { openAICompletionsApi } = await import('@earendil-works/pi-ai/api/openai-completions.lazy');
  let models;
  if (realModels && realModels.length > 0) {
    models = buildGatewayModels(realModels, providerId, baseUrl, 'openai-completions') as never;
    debugLog(`[GatewayProvider] Using ${realModels.length} REAL models from gateway (${baseUrl}).`);
  } else {
    models = await fallbackOpenAiModels(providerId, baseUrl);
  }
  return createProvider({
    id: providerId,
    name: `${providerId} (Gateway)`,
    baseUrl,
    auth: { apiKey: envApiKeyAuth(`${providerId} API key`, ['OPENAI_API_KEY']) },
    models,
    api: openAICompletionsApi() as never,
  });
}

/**
 * FIX 1+4+B: build a gateway provider whose models come from the gateway's REAL
 * `/v1/models` list (fetched WITH the API key — the gateway 401s without it).
 * The static pi-ai catalog is ONLY a fallback when the gateway list is unavailable.
 * `preloadedModels` (SA4E-369 UAT root-cause fix) lets a caller that already
 * fetched the real list hand it in — the fetch is skipped (no double /v1/models
 * round-trip); `undefined`/omitted keeps the self-fetching legacy behavior.
 */
export async function createGatewayProvider(
  providerId: string,
  baseUrl: string,
  apiKey?: string,
  preloadedModels?: ChatModelEntry[]
): Promise<Provider> {
  const realModels = await resolveRealModels(baseUrl, apiKey, preloadedModels);
  if (providerId === 'anthropic') return anthropicGatewayProvider(providerId, baseUrl, realModels);
  return openAiGatewayProvider(providerId, baseUrl, realModels);
}
