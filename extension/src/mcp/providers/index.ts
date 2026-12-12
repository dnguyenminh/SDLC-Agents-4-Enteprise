import { getSetting } from "../../config/settings-migration";
/**
 * LLM Provider Factory — KSA-210
 * Creates provider instances based on VS Code configuration.
 * Providers are lazy-loaded to minimize extension activation cost.
 * Uses data-driven registry for 20+ providers.
 */

import * as vscode from "vscode";
import type { LlmProvider, LlmProviderType } from "../llm-provider";
import { getProviderDef, PROVIDER_REGISTRY } from "./provider-registry";
import { PROVIDER_BASE_URL_KEYS } from "../../models/LlmProviderConfig";
import { readLlmApiKey } from "../../config/llm-secret-keys";
// SA4E-445 — the providers are STATIC imports, not lazy `require()` calls:
// a CJS `require("./openai-provider")` resolves only in the bundled CJS
// output (esbuild) and THROWS under any ESM consumer (the live E2E runs the
// unbundled sources) — the provider is then never built and the run cannot
// start. `onnxruntime-node` stays lazy (dynamic import) inside the provider.
import { AnthropicProvider } from "./anthropic-provider";
import { OllamaProvider } from "./ollama-provider";
import { OnnxProvider } from "./onnx-provider";
import { OpenAIProvider } from "./openai-provider";

type ExtendedLlmProviderType = LlmProviderType | "onnx" | string;

/** Read a provider API key with migrate-on-read from the legacy namespace. */
function apiKeyReader(secrets: vscode.SecretStorage, providerId: string): () => Promise<string | undefined> {
  return () => readLlmApiKey(secrets, providerId);
}

/**
 * Create an LlmProvider from VS Code settings.
 * Reads sdlcAgents.llm.provider, sdlcAgents.llm.model, sdlcAgents.llm.ollama.baseUrl
 * (SA4E-370 dotted keys; legacy flat values are copied forward once at
 * activation by settings-migration-runner).
 */
export function createLlmProvider(secrets?: vscode.SecretStorage): LlmProvider {
  const providerType = getSetting<string>("llm.provider","llm.provider", "anthropic");
  const customModel = getSetting<string>("llm.model","llm.model", "");
  const ollamaUrl = getSetting<string>("llm.ollama.baseUrl","llm.ollama.baseUrl", "http://localhost:11434");

  // Resolve the base URL from the provider-specific config key (single source of truth).
  // SA4E-370: reads the new dotted per-provider key; the Settings panel now
  // writes the same dotted key, and legacy flat values are copied forward by
  // the one-time activation migration.
  const providerBaseUrlKey = PROVIDER_BASE_URL_KEYS[providerType];
  const providerBaseUrl = providerBaseUrlKey
    ? getSetting<string>(providerBaseUrlKey, "", "")
    : "";
  // Keep "llmBaseUrl" as a generic fallback for custom providers without a
  // dedicated key (undocumented — read directly, no rename involved).
  const customBaseUrl = providerBaseUrl || getSetting<string>("llmBaseUrl", "llmBaseUrl", "");

  return createProviderByType(providerType, secrets, customModel, ollamaUrl, customBaseUrl, customBaseUrl);
}

/** The API-key reader of a provider (no secret store ⇒ no key). */
function keyReader(secrets: vscode.SecretStorage | undefined, providerId: string): () => Promise<string | undefined> {
  return secrets ? apiKeyReader(secrets, providerId) : () => Promise.resolve(undefined);
}

/** The Anthropic-compatible providers (anthropic + kiro). */
function createAnthropicFamily(
  type: string, secrets: vscode.SecretStorage | undefined, customModel: string | undefined, anthropicBaseUrl: string | undefined,
): LlmProvider | undefined {
  if (type === "anthropic") {
    const baseUrl = anthropicBaseUrl || getSetting<string>("llm.anthropic.baseUrl", "llm.anthropic.baseUrl", "");
    return new AnthropicProvider(keyReader(secrets, "anthropic"), baseUrl || undefined, customModel || undefined);
  }
  if (type === "kiro") {
    const gateway = anthropicBaseUrl || getSetting<string>("llm.anthropic.baseUrl", "llm.anthropic.baseUrl", "http://127.0.0.1:8990/anthropic");
    return new AnthropicProvider(keyReader(secrets, "anthropic"), gateway, customModel || undefined);
  }
  return undefined;
}

/** The local providers (ollama + onnx). */
function createLocalFamily(type: string, customModel: string | undefined, ollamaUrl: string | undefined): LlmProvider | undefined {
  if (type === "ollama") return new OllamaProvider(ollamaUrl, customModel || undefined);
  if (type === "onnx") {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || ".";
    return new OnnxProvider(workspaceRoot, customModel || undefined);
  }
  return undefined;
}

/** The OpenAI-compatible provider of the registry (the generic branch). */
function createRegistryProvider(
  type: string, secrets: vscode.SecretStorage | undefined, customModel: string | undefined, openaiBaseUrl: string | undefined,
): LlmProvider | undefined {
  const providerDef = getProviderDef(type);
  if (!providerDef || providerDef.apiType !== "openai-compatible") return undefined;
  // Precedence: explicit arg → provider-specific config key → generic llmBaseUrl → registry default.
  const providerBaseUrlKey = PROVIDER_BASE_URL_KEYS[type];
  const providerConfiguredUrl = providerBaseUrlKey ? getSetting<string>(providerBaseUrlKey, "", "") : "";
  const customUrl = openaiBaseUrl || providerConfiguredUrl || getSetting<string>("llmBaseUrl", "llmBaseUrl", "");
  const baseUrl = customUrl || providerDef.baseUrl;
  const apiKeyFn = providerDef.requiresApiKey && secrets
    ? apiKeyReader(secrets, type)
    : () => Promise.resolve(providerDef.requiresApiKey ? undefined : "not-needed");
  return new OpenAIProvider(apiKeyFn, baseUrl, customModel || undefined);
}

/**
 * Create a specific provider type with explicit configuration.
 * Uses registry to resolve OpenAI-compatible providers generically.
 */
export function createProviderByType(
  type: LlmProviderType | ExtendedLlmProviderType,
  secrets?: vscode.SecretStorage,
  customModel?: string,
  ollamaUrl?: string,
  anthropicBaseUrl?: string,
  openaiBaseUrl?: string
): LlmProvider {
  // Special cases: native providers with custom implementations.
  const special = createAnthropicFamily(type, secrets, customModel, anthropicBaseUrl)
    ?? createLocalFamily(type, customModel, ollamaUrl);
  if (special) return special;
  // Generic: all other providers use OpenAI-compatible API.
  const registry = createRegistryProvider(type, secrets, customModel, openaiBaseUrl);
  if (registry) return registry;
  // Fallback: try as OpenAI-compatible with custom base URL.
  if (openaiBaseUrl) {
    const apiKeyFn = secrets ? apiKeyReader(secrets, type) : () => Promise.resolve(undefined);
    return new OpenAIProvider(apiKeyFn, openaiBaseUrl, customModel || undefined);
  }
  throw new Error(`Unknown LLM provider type: ${type}. Add it to provider-registry.ts or provide a base URL.`);
}

/** Re-export registry for settings panel */
export { PROVIDER_REGISTRY, getProviderDef, getProvidersByCategory } from "./provider-registry";
