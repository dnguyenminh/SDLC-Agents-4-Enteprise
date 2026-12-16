/**
 * ChatPanelProvider — LLM model configuration updates.
 */

import * as vscode from "vscode";
// SA4E-454 dot 8.3.2: a workspace settings.json override must not shadow the
// picked model (Global-only writes were invisible while .vscode pinned llm.*).
import { writeLlmSetting } from "../../config/write-llm-setting";

/** Persist the picked LLM model ("auto" clears the override). */
export async function setLlmModelConfig(model: string): Promise<void> {
  try {
    await writeLlmSetting("llm.model", model === "auto" ? undefined : model);
  } catch (err) {
    console.debug("[ChatPanelProvider] handleSetModel config update failed: " + (err as Error).message);
  }
}

/** Get the currently configured LLM model (from settings). */
export function getLlmModelConfig(): string {
  const config = vscode.workspace.getConfiguration("sdlcAgents");
  const model = config.get<string>("llm.model");
  return model || "auto";
}
