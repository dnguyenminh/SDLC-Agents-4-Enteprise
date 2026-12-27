/**
 * LlmTestService — handles LLM connection testing logic.
 * Extracted from SettingsPanel for SRP.
 */

import * as vscode from "vscode";
import { createProviderByType } from "../mcp/providers";
// SA4E-454 dot 8.3: the probe + the explicit-key wrapper live in llm-probe.ts
// (the ≤200-line file standard) — behaviour preserved exactly.
import { probeLlmEndToEnd, describeLlmError, secretsWithExplicitKey } from "./llm-probe";
import { PROVIDER_BASE_URL_KEYS, PROVIDER_BASE_URL_DEFAULTS, PROVIDER_BASE_URL_LEGACY_KEYS } from "../models";
import { getSetting } from "../config/settings-migration";

const TEST_TIMEOUT_MS = 10000;
const AUTO_TEST_TIMEOUT_MS = 8000;

/** The active profile of the Memento store (undefined = flat-config mode). */
interface ActiveProfile { provider: string; model: string; baseUrl?: string; useDefaultUrl: boolean; }

/** The resolved probe target of testLlm (provider/model/baseUrls). */
interface TestTarget {
  providerType: string; model?: string; ollamaUrl: string;
  anthropicBaseUrl: string; openaiBaseUrl: string;
}

/**
 * SA4E-390: with the multi-provider table, the standalone "Test LLM" button
 * sends no override — resolve provider/model/baseUrl from the ACTIVE profile
 * first, then fall back to the flat llm.* settings (legacy single-provider).
 * The probe sends a real completion, so it MUST use the model the user
 * configured (a local llama-server rejects the hard-coded default with 400).
 */
function resolveTestTarget(
  active: ActiveProfile | undefined, providerOverride?: string, baseUrlOverride?: string, modelOverride?: string,
): TestTarget {
  const providerType = providerOverride || active?.provider || getSetting<string>("llm.provider", "llm.provider", "anthropic");
  const activeBaseUrl = active && !active.useDefaultUrl ? active.baseUrl : undefined;
  const model = (modelOverride && modelOverride.trim()) || active?.model
    || getSetting<string>("llm.model", "llm.model", "") || undefined;
  return {
    providerType, model,
    ollamaUrl: getSetting<string>("llm.ollama.baseUrl", "llm.ollama.baseUrl", "http://localhost:11434"),
    anthropicBaseUrl: providerType === "anthropic"
      ? (baseUrlOverride || activeBaseUrl || getSetting<string>("llm.anthropic.baseUrl", "llm.anthropic.baseUrl", "")) : "",
    openaiBaseUrl: providerType !== "anthropic"
      ? (baseUrlOverride || activeBaseUrl || getSetting<string>("llm.openai.baseUrl", "llm.openai.baseUrl", "")) : "",
  };
}

/** The provider + baseUrls of the auto-test after a provider switch. */
function autoTestConfig(provider: string): { model?: string; anthropicBaseUrl: string; openaiBaseUrl: string } {
  const baseUrlKey = PROVIDER_BASE_URL_KEYS[provider];
  const defaultUrl = PROVIDER_BASE_URL_DEFAULTS[provider] || "";
  const baseUrl = baseUrlKey
    ? (getSetting<string>(baseUrlKey, PROVIDER_BASE_URL_LEGACY_KEYS[provider], "") || defaultUrl) : "";
  return {
    model: getSetting<string>("llm.model", "llm.model", "") || undefined,
    anthropicBaseUrl: provider === "anthropic" ? baseUrl : "",
    openaiBaseUrl: provider !== "anthropic" ? baseUrl : "",
  };
}

/** Build the probe provider of a profile config (explicit-key aware). */
function buildProfileProvider(config: any, secrets: vscode.SecretStorage, ollamaUrl: string) {
  const provider = config.provider;
  const wrapped = secretsWithExplicitKey(secrets, provider, { explicitApiKey: config.apiKey, profileId: config.profileId });
  return createProviderByType(
    provider as any, wrapped, config.model || undefined, ollamaUrl,
    provider === "anthropic" ? (config.baseUrl || "") : "",
    provider !== "anthropic" ? (config.baseUrl || "") : "",
  );
}

/** The profile-test result — the model note makes "No models loaded" actionable. */
function profileTestResult(
  provider: string, model: string | undefined, error: string | null, testedAt: string,
): { success: boolean; message?: string; error?: string; status: string; testedAt: string } {
  const modelNote = model ? ` (model: ${model})` : "";
  if (!error) {
    return { success: true, message: `Connected to ${provider} successfully${modelNote}.`, status: "connected", testedAt };
  }
  return { success: false, error: `${error}${modelNote}`, status: "failed", testedAt };
}

export class LlmTestService {
  // SA4E-390: globalState lets the standalone "Test LLM" button resolve the
  // active profile from the Memento store (profiles no longer live in config).
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly globalState?: vscode.Memento
  ) {}

  /**
   * Test LLM connection with given provider/baseUrl overrides.
   * Returns result and fires appropriate VS Code commands.
   */
  async testLlm(
    providerOverride?: string,
    baseUrlOverride?: string,
    modelOverride?: string
  ): Promise<{ success: boolean; message?: string; error?: string }> {
    const t = resolveTestTarget(this.getActiveProfile(), providerOverride, baseUrlOverride, modelOverride);
    try {
      const provider = createProviderByType(
        t.providerType as any, this.secrets, t.model, t.ollamaUrl, t.anthropicBaseUrl, t.openaiBaseUrl,
      );
      const error = await probeLlmEndToEnd(provider, TEST_TIMEOUT_MS);
      provider.dispose();
      if (!error) {
        vscode.commands.executeCommand("sdlcAgents.notifyLlmConnected");
        return { success: true, message: `Connected to ${t.providerType} successfully.` };
      }
      vscode.commands.executeCommand("sdlcAgents.notifyLlmDisconnected");
      return { success: false, error };
    } catch (err: any) {
      vscode.commands.executeCommand("sdlcAgents.notifyLlmDisconnected");
      return { success: false, error: describeLlmError(err as Error) };
    }
  }

  /**
   * SA4E-390: read the active LLM profile (provider/model/baseUrl) from config.
   * Returns undefined when no profile is active (legacy flat-config mode).
   */
  private getActiveProfile(): ActiveProfile | undefined {
    try {
      // SA4E-390: profiles live in globalState; fall back to config for older state.
      const activeId = this.globalState
        ? this.globalState.get<string>("sdlcAgents.llm.activeProfileId")
        : vscode.workspace.getConfiguration("sdlcAgents").get<string>("llm.activeProfileId");
      if (!activeId) { return undefined; }
      const profiles = this.globalState
        ? this.globalState.get<any[]>("sdlcAgents.llm.profiles", [])
        : vscode.workspace.getConfiguration("sdlcAgents").get<any[]>("llm.profiles", []);
      const p = (profiles || []).find((x) => x && x.id === activeId);
      if (!p) { return undefined; }
      return { provider: p.provider, model: p.model, baseUrl: p.baseUrl, useDefaultUrl: p.useDefaultUrl !== false };
    } catch {
      return undefined;
    }
  }

  /**
   * Auto-test a provider and notify chat panel badge.
   */
  async autoTestAndNotify(provider: string): Promise<{ success: boolean; message?: string; error?: string }> {
    const ollamaUrl = getSetting<string>("llm.ollama.baseUrl","llm.ollama.baseUrl", "http://localhost:11434");
    const t = autoTestConfig(provider);
    try {
      const testProvider = createProviderByType(
        provider as any, this.secrets, t.model,
        ollamaUrl, t.anthropicBaseUrl, t.openaiBaseUrl,
      );
      const error = await probeLlmEndToEnd(testProvider, AUTO_TEST_TIMEOUT_MS);
      testProvider.dispose();

      if (!error) {
        vscode.commands.executeCommand("sdlcAgents.notifyLlmConnected");
        return { success: true, message: `Connected to ${provider} successfully.` };
      }
      vscode.commands.executeCommand("sdlcAgents.notifyLlmDisconnected");
      return { success: false, error };
    } catch (err) {
      vscode.commands.executeCommand("sdlcAgents.notifyLlmDisconnected");
      return { success: false, error: describeLlmError(err as Error) };
    }
  }

  /**
   * Test a specific provider profile config.
   * SA4E-454 dot 8.3: `config.apiKey` (typed in the Edit Provider modal, not
   * yet saved) and `config.profileId` (the profile-stored key) are resolved via
   * the explicit-key SecretStorage wrapper — explicit ?? flat ?? profile key.
   */
  async testProfile(profileId: string, config: any): Promise<{ success: boolean; message?: string; error?: string; status?: string; testedAt?: string }> {
    const ollamaUrl = getSetting<string>("llm.ollama.baseUrl","llm.ollama.baseUrl", "http://localhost:11434");
    // SA4E-454 dot 8.3.2 P2: fall back to the profileId argument so the table
    // row's 🔄 Test reads the profile-stored key even when config omits it.
    const cfg = { ...config, profileId: config.profileId ?? profileId };
    try {
      const providerInstance = buildProfileProvider(cfg, this.secrets, ollamaUrl);
      const error = await probeLlmEndToEnd(providerInstance, TEST_TIMEOUT_MS);
      providerInstance.dispose();
      return profileTestResult(config.provider, config.model, error, new Date().toISOString());
    } catch (err: any) {
      return { success: false, error: describeLlmError(err as Error), status: "failed", testedAt: new Date().toISOString() };
    }
  }
}