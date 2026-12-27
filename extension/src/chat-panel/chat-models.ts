/**
 * Chat Panel Model Catalog — KSA-237
 * Single source of truth for the per-provider model list shown in the Chat
 * Panel model dropdown. Mirrors the catalog used by the Settings panel so the
 * dropdown reflects the provider configured in SDLC Settings
 * (sdlcAgents.llmProvider) instead of a hardcoded mixed list.
 *
 * When the Anthropic base URL points at the local gateway (127.0.0.1),
 * the model list is fetched live from GET http://127.0.0.1:{port}/v1/models
 * which surfaces all available Kiro models. Falls back to this static catalog
 * when the gateway is unreachable.
 *
 * The catalog is split in two modules so this file stays inside the repo size
 * gate (≤ 200 lines / ≤ 20 SLOC per function):
 *   - `chat-models-catalog.ts`  → the static per-provider catalog;
 *   - `chat-models-gateway.ts`  → the live gateway `/v1/models` fetch.
 * Both are re-exported here, so every existing import keeps working.
 */

import type { ChatModelEntry } from "./message-protocol";
import { AVAILABLE_MODELS, DEFAULT_MODELS } from "./chat-models-catalog";

export type { ChatProvider } from "./chat-models-catalog";
export { AVAILABLE_MODELS, DEFAULT_MODELS };
export { fetchGatewayModels } from "./chat-models-gateway";

/**
 * Get the static fallback model list for a provider (never undefined).
 * SA4E-454 dot 8.3 Muc 3: NO anthropic fallback — an unknown/cloud provider
 * (nvidia, google, deepseek, mistral…) has NO static catalog; the OLD fallback
 * filled the picker with the whole Claude catalog under the wrong provider.
 */
export function getStaticModels(provider: string): ChatModelEntry[] {
  return AVAILABLE_MODELS[provider] ?? [];
}

/** Get the default model id for a provider. */
export function getDefaultModel(provider: string): string {
  return DEFAULT_MODELS[provider] ?? "";
}
