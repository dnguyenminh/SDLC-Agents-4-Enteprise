import { getSetting } from "../../../config/settings-migration";
/**
 * LlmSettingsHandler — LLM provider settings messages (SA4E-323 refactor).
 * Split out of SettingsMessageHandler for SRP / ≤200-LOC compliance.
 * Behavior-preserving: message types and postMessage payloads unchanged.
 */

import * as vscode from "vscode";
// SA4E-454 dot 8.3 Muc 1: the SECRET_KEYS map has only 4 keys — every registry
// provider needs its own slot (`sdlcAgents.<id>ApiKey` + legacy fallback).
import { llmSecretKey, legacyLlmSecretKey } from "../../../config/llm-secret-keys.js";
// SA4E-454 dot 8.3.2: a workspace override must not shadow the base-URL write.
import { writeLlmSetting } from "../../../config/write-llm-setting";
import { LlmTestService } from "../../../services/LlmTestService";
import { ProviderConfigService } from "../../../services/ProviderConfigService";

/**
 * Base-URL config key per provider. SA4E-370: dotted keys are now the single
 * read/write target — updateConfig writes them to settings.json and reads go
 * straight to the same key (legacy flat values were copied forward once by
 * the activation migration).
 */
const BASE_URL_KEYS: Record<string, string> = {
  anthropic: "llm.anthropic.baseUrl",
  openai: "llm.openai.baseUrl",
  lmstudio: "llm.lmstudio.baseUrl",
  openrouter: "llm.openrouter.baseUrl",
};

/** Handles LLM provider/model/key/ollama/test messages for the Settings panel. */
export class LlmSettingsHandler {
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly llmTestService: LlmTestService,
    private readonly configService: ProviderConfigService,
    private readonly postMessage: (msg: any) => void
  ) {}

  /** Fetch and post the model list for a provider. */
  async getModels(provider: string): Promise<void> {
    const currentModel = getSetting<string>("llm.model","llm.model", "");
    const { models, selected, defaultModel } = await this.configService.getModels(provider, currentModel);
    this.postMessage({ type: "models", provider, models, selected, defaultModel });
  }

  /** Persist a provider-specific base URL (optional override). */
  async setBaseUrl(provider: string, url: string): Promise<void> {
    const key = BASE_URL_KEYS[provider];
    if (key) { await writeLlmSetting(key, url); }
  }

  /** Store an API key in SecretStorage (SA4E-454 dot 8.3: llmSecretKey — any provider). */
  async saveApiKey(provider: string, key: string): Promise<void> {
    try {
      await this.secrets.store(llmSecretKey(provider), key);
      this.postMessage({ type: "keySaved", provider, success: true });
    } catch (err: any) {
      this.postMessage({ type: "keySaved", provider, success: false, error: err.message });
    }
  }

  /** Remove a stored API key (new + legacy so migrate-on-read cannot resurrect it). */
  async clearApiKey(provider: string): Promise<void> {
    await this.secrets.delete(llmSecretKey(provider));
    await this.secrets.delete(legacyLlmSecretKey(provider));
    this.postMessage({ type: "keyCleared", provider });
  }

  /** Probe a local Ollama server (5s timeout). */
  async testOllama(url: string): Promise<void> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`${url}/api/tags`, { signal: controller.signal });
      clearTimeout(timeout);
      const error = response.ok ? undefined : `HTTP ${response.status}`;
      this.postMessage({ type: "ollamaTested", success: response.ok, error });
    } catch (err: any) {
      this.postMessage({ type: "ollamaTested", success: false, error: err.message });
    }
  }

  /** Run an end-to-end LLM test prompt. */
  async testLlm(provider?: string, baseUrl?: string, model?: string): Promise<void> {
    const result = await this.llmTestService.testLlm(provider, baseUrl, model);
    this.postMessage({ type: "llmTestResult", ...result });
  }

  /** Auto-test after a provider switch and notify. */
  async autoTest(provider: string): Promise<void> {
    const result = await this.llmTestService.autoTestAndNotify(provider);
    this.postMessage({ type: "llmTestResult", ...result });
  }
}
