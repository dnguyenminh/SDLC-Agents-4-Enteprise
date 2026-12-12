/**
 * ChatPanelProvider — SA4E-445 SessionCompactor construction.
 * Extracted from the ChatPanelProvider constructor: prefer a high-quality
 * LLM-generated structured summary, fall back to the heuristic summarizer
 * when the provider is unavailable (createLlmProvider THROWS on an unknown
 * provider type — compaction stays available either way).
 */

import type * as vscode from "vscode";
import { createLlmProvider } from "../../mcp/providers";
import type { LlmMessage, LlmProvider } from "../../mcp/llm-provider";
import { SessionCompactor, type LlmCompactionProvider } from "../../pi-agent/session-compactor";

/** Build the provider's SessionCompactor (LLM-backed when possible). */
export function createSessionCompactor(
  secrets: vscode.SecretStorage | undefined,
  workspaceRoot: string,
): SessionCompactor {
  return new SessionCompactor(createCompactionLlm(secrets), { workspaceRoot });
}

/** The LLM provider for compaction, or undefined when it cannot be built. */
function createCompactionLlm(secrets: vscode.SecretStorage | undefined): LlmCompactionProvider | undefined {
  try {
    return adaptLlmProvider(createLlmProvider(secrets));
  } catch (err) {
    console.debug(`[ChatPanel] compaction LLM provider unavailable (heuristic fallback): ${
      err instanceof Error ? err.message : String(err)
    }`);
    return undefined;
  }
}

/** Adapt the chat LlmProvider to the minimal chat() contract of the compactor. */
function adaptLlmProvider(llm: LlmProvider): LlmCompactionProvider {
  return {
    chat: (messages, options) => llm.chat(messages as LlmMessage[], options),
  };
}