/**
 * ChatModelManager — handles model list fetching and sending to webview.
 *
 * SA4E-454 dot 8.3 Muc 3: with `secrets`/`globalState` injected (production),
 * the picker aggregates the models of EVERY connected provider/profile
 * (connected-providers-models.ts) instead of ONE provider's catalog with an
 * anthropic fallback. The legacy single-provider path stays as the fallback
 * when nothing is connected (tests / legacy call sites keep working).
 */
import * as vscode from "vscode";
import { getStaticModels, getDefaultModel, fetchGatewayModels } from "./chat-models";
import { collectConnectedModels } from "./connected-providers-models";
import type { ChatExtToWebviewMessage, ChatModelEntry } from "./message-protocol";
import { readProviderTurnConfig } from "../pi-workflow/pi-provider-config-bridge.js";

export class ChatModelManager {
  constructor(
    private readonly sendToWebview: (msg: ChatExtToWebviewMessage) => void,
    private readonly secrets?: vscode.SecretStorage,
    private readonly globalState?: vscode.Memento,
  ) {}

  /**
   * Build and send the provider-aware model list to the webview.
   * For gateway providers, attempts /v1/models first, falling back to static catalog.
   * SA4E-369 UAT fix: provider/baseUrl/model read via the SHARED config helper
   * (dot keys + legacy flat-key fallback) — plain config.get('llm.provider')
   * returned the manifest default for users still holding the flat keys
   * (llmProvider=lmstudio), so the webview showed the wrong model list.
   */
  async sendModels(): Promise<void> {
    if (this.secrets || this.globalState) {
      const aggregated = await this.sendAggregatedModels();
      if (aggregated) return;
    }
    await this.sendSingleProviderModels();
  }

  /** The multi-provider path — true when it produced a list. */
  private async sendAggregatedModels(): Promise<boolean> {
    const { models, selectedProfileId } = await collectConnectedModels({
      secrets: this.secrets, globalState: this.globalState,
    });
    if (models.length === 0) return false;
    const { configuredModelId } = readProviderTurnConfig();
    const serverHasAuto = models.some((m) => m.id.toLowerCase() === "auto");
    const selected = keepConfiguredSelected(models, configuredModelId);
    this.sendToWebview({
      type: "chat:models", provider: readProviderTurnConfig().providerId, models, selected,
      supportsAuto: serverHasAuto, ...(selectedProfileId ? { selectedProfileId } : {}),
    } as ChatExtToWebviewMessage);
    return true;
  }

  /** The legacy single-provider path (unchanged behaviour). */
  private async sendSingleProviderModels(): Promise<void> {
    const { providerId: provider, baseUrl, configuredModelId: llmModel } = readProviderTurnConfig();
    let models = getStaticModels(provider);
    const isLocalGatewayBaseUrl = baseUrl !== undefined && baseUrl.includes("127.0.0.1");
    if (isLocalGatewayBaseUrl || provider === "lmstudio") {
      const gatewayBaseUrl = baseUrl ?? (provider === "lmstudio" ? "http://localhost:1234/v1" : undefined);
      if (gatewayBaseUrl) {
        const gatewayModels = await fetchGatewayModels(gatewayBaseUrl);
        if (gatewayModels && gatewayModels.length > 0) models = gatewayModels;
      }
    }
    // SA4E-391: "auto" is offered ONLY when the LLM server advertises it.
    const serverHasAuto = models.some((m) => m.id.toLowerCase() === "auto");
    const selected = resolveSingleSelection(models, llmModel, serverHasAuto, provider);
    this.sendToWebview({
      type: "chat:models", provider, models, selected, supportsAuto: serverHasAuto,
    });
  }
}

/**
 * Resolve the selected model of the legacy path (mutates the list when the
 * saved model is missing from the catalog). SA4E-454 dot 8.3: extracted from
 * sendSingleProviderModels for the ≤20-SLOC rule — behaviour unchanged.
 */
function resolveSingleSelection(
  models: ChatModelEntry[], llmModel: string, serverHasAuto: boolean, provider: string,
): string {
  if (llmModel && llmModel.toLowerCase() === "auto" && !serverHasAuto) {
    return models.length > 0 ? models[0].id : getDefaultModel(provider);
  }
  if (llmModel && !models.some((m) => m.id === llmModel)) {
    models.push({ id: llmModel, name: llmModel });
  }
  return llmModel || (models.length > 0 ? models[0].id : getDefaultModel(provider));
}

/**
 * SA4E-454 dot 8.7.1 P0 #1 — keep the REAL configured model selected. When it
 * is temporarily missing from the aggregated catalog (a provider not yet
 * connected), the old code snapped back to `models[0]` (Bonsai-8B) after a
 * Reload Window. We instead push the configured model into the list (same
 * shape as `resolveSingleSelection`) and keep it selected.
 */
function keepConfiguredSelected(models: ChatModelEntry[], configuredModelId: string): string {
  const real = Boolean(configuredModelId) && configuredModelId.toLowerCase() !== "auto";
  if (real && !models.some((m) => m.id === configuredModelId)) {
    models.push({ id: configuredModelId, name: configuredModelId, provider: readProviderTurnConfig().providerId });
  }
  return configuredModelId && models.some((m) => m.id === configuredModelId)
    ? configuredModelId
    : (models[0]?.id ?? getDefaultModel(""));
}
