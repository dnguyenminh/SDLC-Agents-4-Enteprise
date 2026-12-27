/**
 * llm-probe — the end-to-end probe + the explicit-key SecretStorage wrapper.
 *
 * SA4E-454 dot 8.3 Muc 2: extracted from LlmTestService (the ≤200-line file
 * standard). The probe sends a real minimal completion and requires a response
 * — a reachable-but-unusable endpoint (401/403, wrong model) MUST fail. The
 * wrapper lets the Edit Provider modal test a TYPED key before it is saved
 * (explicitApiKey ?? profile key ?? flat provider key) without persisting it.
 */
import * as vscode from "vscode";
import type { LlmProvider } from "../mcp/llm-provider";
import { llmSecretKey } from "../config/llm-secret-keys.js";

/**
 * End-to-end LLM probe: send a real minimal completion and require a response.
 * @returns null on success (model answered); an actionable error string otherwise.
 */
export async function probeLlmEndToEnd(provider: LlmProvider, timeoutMs: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const reply = await provider.chat(
      [{ role: "user", content: "ping" }],
      { maxTokens: 1, temperature: 0, signal: controller.signal }
    );
    // A successful HTTP 200 with an empty/garbage body is still a failure:
    // a working model returns a string (may be empty on max_tokens=1, so we
    // only require the call to resolve without throwing).
    if (typeof reply !== "string") {
      return "LLM returned an unexpected response. Check the model name and server.";
    }
    return null;
  } catch (err) {
    return describeLlmError(err as Error);
  } finally {
    clearTimeout(timer);
  }
}

/** Map a raw chat() failure to an actionable, user-facing message. */
export function describeLlmError(err: Error): string {
  const raw = err?.message || String(err);
  const lower = raw.toLowerCase();
  if (lower.includes("abort") || lower.includes("timed out") || lower.includes("timeout")) {
    return "Connection timed out — the LLM server did not respond. Is it running at the configured Base URL?";
  }
  if (lower.includes("401") || lower.includes("403") || lower.includes("unauthorized") || lower.includes("forbidden")) {
    return "Reachable but authentication failed (401/403). Check the API key for this provider.";
  }
  if (lower.includes("404")) {
    return "Endpoint reached but returned 404 — check the Base URL path and the model name.";
  }
  if (lower.includes("econnrefused") || lower.includes("fetch failed") || lower.includes("network") || lower.includes("enotfound")) {
    return "Cannot reach the LLM server. Verify it is running and the Base URL is correct.";
  }
  return `LLM test failed: ${raw}`;
}

/**
 * A SecretStorage view whose provider key resolves to
 * explicitApiKey ?? the saved flat key ?? the profile key — the key typed in
 * the Edit Provider modal is NEVER logged and NEVER persisted here.
 */
export function secretsWithExplicitKey(
  secrets: vscode.SecretStorage, providerId: string, opts: { explicitApiKey?: string; profileId?: string },
): vscode.SecretStorage {
  const key = llmSecretKey(providerId);
  const profileKey = opts.profileId ? `sdlcAgents.${opts.profileId}ApiKey` : undefined;
  // SA4E-454 dot 8.3.1: trim the explicit key — an EMPTY/whitespace string must
  // NOT win over the saved keys (the old `??` let "" through and masked the
  // real key). Priority: explicit (non-blank) → profile key → flat provider key.
  const explicit = opts.explicitApiKey?.trim() || undefined;
  const get = async (k: string): Promise<string | undefined> => {
    if (k !== key) return secrets.get(k);
    return explicit
      ?? (profileKey ? await secrets.get(profileKey) : undefined)
      ?? (await secrets.get(k));
  };
  return {
    get,
    store: (k: string, v: string) => secrets.store(k, v),
    delete: (k: string) => secrets.delete(k),
    onDidChange: secrets.onDidChange,
  } as unknown as vscode.SecretStorage;
}
