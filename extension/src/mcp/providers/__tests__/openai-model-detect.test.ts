/**
 * DEFECT-CHAT16K-02 — Unit tests for detectLocalContextWindow priority
 * (preferredModelId -> loaded -> first valid model) and OpenAIProvider wiring.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { detectLocalContextWindow, extractModelContextWindow } from "../openai-model-detect";
import { OpenAIProvider } from "../openai-provider";

function mockModelsResponse(models: unknown[]): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify({ data: models }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })) as unknown as typeof fetch;
}

describe("DEFECT-CHAT16K-02 — detectLocalContextWindow & OpenAIProvider", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; });

  it("skips unloaded data[0] without n_ctx and selects loaded data[1] via meta.n_ctx or --ctx-size", async () => {
    globalThis.fetch = mockModelsResponse([
      { id: "prism-ml/Bonsai-8B-gguf:Q1_0", status: { value: "unloaded" } },
      { id: "qwen-text", status: { value: "loaded", args: ["--model", "qwen.gguf", "--ctx-size", "16384"] }, meta: { n_ctx: 16384 } },
    ]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(16384);

    // Without meta.n_ctx, parses --ctx-size from status.args
    globalThis.fetch = mockModelsResponse([
      { id: "prism-ml/Bonsai-8B-gguf:Q1_0", status: { value: "unloaded" } },
      { id: "qwen-text", status: { value: "loaded", args: ["--ctx-size", "16384"] } },
    ]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(16384);
  });

  it("prefers preferredModelId when it exposes a valid context window", async () => {
    globalThis.fetch = mockModelsResponse([
      { id: "loaded-default", status: { value: "loaded" }, context_length: 8192 },
      { id: "target-model", status: { value: "unloaded" }, max_model_len: 32768 },
    ]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1", "target-model")).toBe(32768);
  });

  it("falls back to loaded model then first model with valid context window (including --ctx-size=N)", async () => {
    globalThis.fetch = mockModelsResponse([
      { id: "preferred-no-ctx", status: { value: "unloaded" } },
      { id: "loaded-no-ctx", status: { value: "loaded" } },
      { id: "third-valid", status: { value: "unloaded", args: ["--ctx-size=24576"] } },
    ]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1", "preferred-no-ctx")).toBe(24576);
  });

  it("OpenAIProvider.detectContextWindow passes defaultModel to detectLocalContextWindow", async () => {
    globalThis.fetch = mockModelsResponse([
      { id: "bonsai-unloaded", status: { value: "unloaded" } },
      { id: "qwen-loaded", status: { value: "loaded" }, context_length: 8192 },
      { id: "qwen-16k", status: { value: "loaded" }, meta: { n_ctx: 16384 } },
    ]);

    const provider = new OpenAIProvider(async () => "", "http://127.0.0.1:1234/v1", "qwen-16k");
    await provider.detectContextWindow();
    expect(provider.contextWindowTokens).toBe(16384);
  });

  it("extracts max_context_length and loaded_context_length from LM Studio 0.3.x model payloads", async () => {
    // Model with loaded_context_length
    expect(extractModelContextWindow({ id: "lmstudio-loaded", loaded_context_length: 16384 })).toBe(16384);

    // Model with max_context_length
    expect(extractModelContextWindow({ id: "lmstudio-max", max_context_length: 32768 })).toBe(32768);

    // Priority: loaded_context_length takes precedence over max_context_length and context_length
    expect(
      extractModelContextWindow({
        id: "lmstudio-priority",
        loaded_context_length: 16384,
        max_context_length: 32768,
        context_length: 8192,
        meta: { n_ctx: 4096 },
      })
    ).toBe(16384);

    // detectLocalContextWindow detects LM Studio model with max_context_length
    globalThis.fetch = mockModelsResponse([
      { id: "lmstudio-qwen", status: { value: "loaded" }, max_context_length: 16384 },
    ]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(16384);
  });
});
