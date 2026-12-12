/**
 * SA4E-445 lane D — gateway MODEL mapping, split out of pi-gateway-provider.ts
 * to satisfy the 200-line/20-line size gate. Re-exported from there, so every
 * existing import keeps working.
 */
import { localThinkingCompat, type LocalThinkingCompat } from './pi-gateway-local-thinking.js';

/** A pi-ai Model built from a real gateway model entry. */
export interface GatewayModel {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  /** SA4E-445 JJ22: only set for LOCAL servers so pi-ai emits a per-request thinking toggle. */
  compat?: LocalThinkingCompat;
  input: string[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
}

/** Raw shape of one entry from the gateway's /v1/models list. */
export interface GatewayModelInput {
  id: string;
  name?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  max_output_tokens?: number;
  max_completion_tokens?: number;
  max_tokens?: number;
}

/**
 * Fallback context window when the gateway's /v1/models carries no window
 * metadata (context_length / meta.n_ctx). Local servers (llama-server) and
 * vLLM report it; unknown cloud gateways fall back to this value.
 * SA4E-369 UAT follow-up: this fallback was once applied UNCONDITIONALLY,
 * making the budget gates believe a 65536-token llama-server had 128k.
 */
export const LOCAL_DEFAULT_CONTEXT_WINDOW = 16384;
export const GATEWAY_DEFAULT_CONTEXT_WINDOW = 128000;

const DEFAULT_MAX_OUTPUT_TOKENS = 16384;
const SMALL_CONTEXT_THRESHOLD = 32768;
const LOCAL_PROVIDER_IDS = new Set(['lmstudio', 'ollama', 'onnx']);
const LOCAL_PORT_MARKERS = [':1234', ':11434']; // LM Studio, Ollama
const CLOUD_GATEWAY_PORT_MARKERS = [':20128', ':8990']; // OmniRoute, Anthropic gateway
const LOCAL_HOST_MARKERS = ['localhost', '127.0.0.1', '::1', '0.0.0.0'];
const CLOUD_PROVIDER_IDS = new Set(['anthropic', 'openrouter']);

function hasAny(haystack: string, needles: readonly string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

/** Local endpoint detector for fallback safety (lmstudio, ollama, onnx, localhost, 127.0.0.1, etc.). */
export function isLocalEndpoint(providerId?: string, baseUrl?: string): boolean {
  const pid = providerId?.toLowerCase();
  if (pid && LOCAL_PROVIDER_IDS.has(pid)) return true;
  if (!baseUrl) return false;
  const urlLower = baseUrl.toLowerCase();
  if (hasAny(urlLower, LOCAL_PORT_MARKERS)) return true;
  if (hasAny(urlLower, CLOUD_GATEWAY_PORT_MARKERS)) return false;
  return !CLOUD_PROVIDER_IDS.has(pid ?? '') && hasAny(urlLower, LOCAL_HOST_MARKERS);
}

/** A sanitized gateway-reported window, or local/cloud fallback. */
export function contextWindowOf(reported?: number, providerId?: string, baseUrl?: string): number {
  if (typeof reported === 'number' && Number.isFinite(reported) && reported >= 1000) {
    return Math.floor(reported);
  }
  if (isLocalEndpoint(providerId, baseUrl)) {
    return LOCAL_DEFAULT_CONTEXT_WINDOW;
  }
  return GATEWAY_DEFAULT_CONTEXT_WINDOW;
}

/** Resolve safe maxTokens from model metadata, capped for small contexts (<= 32768). */
function maxTokensOf(entry: GatewayModelInput, contextWindow: number): number {
  const raw = entry.maxOutputTokens ?? entry.max_output_tokens ?? entry.max_completion_tokens ?? entry.max_tokens;
  const rawMaxTokens =
    typeof raw === 'number' && Number.isFinite(raw) && raw > 0
      ? Math.floor(raw)
      : DEFAULT_MAX_OUTPUT_TOKENS;
  if (contextWindow <= SMALL_CONTEXT_THRESHOLD) {
    const safeCap = Math.min(contextWindow, Math.max(512, Math.floor(contextWindow * 0.25)));
    return Math.min(rawMaxTokens, safeCap);
  }
  return Math.min(rawMaxTokens, contextWindow);
}

/**
 * SA4E-445 JJ22: local servers (llama-server etc.) must receive a per-request
 * thinking toggle, else they run unbounded default thinking. `chat-template`
 * + chatTemplateKwargs sends only `chat_template_kwargs.enable_thinking` (no
 * `preserve_thinking`, which some templates reject). Remote: reasoning false.
 */
function gatewayReasoning(local: boolean): Pick<GatewayModel, 'reasoning' | 'compat'> {
  return local ? { reasoning: true, compat: localThinkingCompat() } : { reasoning: false };
}

/** Map one gateway entry to the pi-ai Model shape (SA4E-289 PI-GATEWAY-MODEL-FIX). */
function toGatewayModel(m: GatewayModelInput, providerId: string, baseUrl: string, api: string): GatewayModel {
  const contextWindow = contextWindowOf(m.contextWindow, providerId, baseUrl);
  return {
    id: m.id,
    name: m.name || m.id,
    api,
    provider: providerId,
    baseUrl,
    ...gatewayReasoning(isLocalEndpoint(providerId, baseUrl)),
    input: ['text', 'image'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens: maxTokensOf(m, contextWindow),
  };
}

/**
 * Map gateway model entries → pi-ai Model shape (SA4E-289 PI-GATEWAY-MODEL-FIX).
 * Keeps `provider: providerId` so auth lookup matches the seeded credential.
 */
export function buildGatewayModels(
  entries: GatewayModelInput[],
  providerId: string,
  baseUrl: string,
  api: string
): GatewayModel[] {
  return entries.map((m) => toGatewayModel(m, providerId, baseUrl, api));
}
