/**
 * Chat Panel model catalog tests — KSA-237 (Chat Panel BUG 2)
 *
 * Verifies the provider-aware model catalog and gateway fetch fallback that
 * back the dynamic Chat Panel model dropdown (replacing the old hardcoded
 * mixed list of providers + models).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  AVAILABLE_MODELS,
  getStaticModels,
  getDefaultModel,
  fetchGatewayModels,
} from "../chat-models";

describe("chat-models catalog (BUG 2)", () => {
  it("returns provider-specific models, not a mixed list", () => {
    const kiro = getStaticModels("kiro").map((m) => m.id);
    const openai = getStaticModels("openai").map((m) => m.id);

    // Kiro mirrors the real Kiro IDE list: claude families + auto + a few
    // non-Claude families (deepseek/minimax/glm/qwen). It must NOT contain
    // OpenAI or Ollama-only ids.
    expect(kiro).toContain("auto");
    expect(kiro.some((id) => id.includes("claude"))).toBe(true);
    expect(kiro.some((id) => id.startsWith("gpt") || id.startsWith("o1") || id.startsWith("o3"))).toBe(false);
    // OpenAI lists only GPT/o-series models, never Claude or Ollama
    expect(openai.some((id) => id.startsWith("gpt") || id.startsWith("o"))).toBe(true);
    expect(openai.some((id) => id.includes("claude"))).toBe(false);
    expect(openai.some((id) => id.includes("llama"))).toBe(false);
  });

  it("returns an EMPTY list for unknown providers (SA4E-454 dot 8.3: no anthropic fallback)", () => {
    // The old fallback filled the nvidia picker with the WHOLE Claude catalog —
    // an unknown/cloud provider has no static catalog; live fetch decides.
    expect(getStaticModels("does-not-exist")).toEqual([]);
    expect(getStaticModels("nvidia")).toEqual([]);
  });

  it("exposes a default model per provider", () => {
    expect(getDefaultModel("kiro")).toBe("auto");
    expect(getDefaultModel("openai")).toBe("gpt-4o");
    expect(getDefaultModel("ollama")).toBe("llama3.1");
  });
});

describe("fetchGatewayModels (BUG 2)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns null when no base URL is provided", async () => {
    expect(await fetchGatewayModels("")).toBeNull();
  });

  it("parses the Anthropic /v1/models envelope from the gateway", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            data: [
              { type: "model", id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" },
              { type: "model", id: "claude-opus-4-6", display_name: "Claude Opus 4.6" },
            ],
          }),
      })
    );

    const models = await fetchGatewayModels("http://127.0.0.1:8990/anthropic");
    expect(models).toEqual([
      { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
      { id: "claude-opus-4-6", name: "Claude Opus 4.6" },
    ]);
  });

  it("parses description and rate_multiplier from the gateway (KSA-237)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            data: [
              {
                type: "model",
                id: "claude-opus-4.8",
                display_name: "Claude Opus 4.8",
                description: "Experimental preview of Claude Opus 4.8 model",
                rate_multiplier: 1.9,
              },
              {
                type: "model",
                id: "claude-sonnet-4.6",
                display_name: "Claude Sonnet 4.6",
                description: "General purpose model",
                rate_multiplier: 1,
              },
            ],
          }),
      })
    );

    const models = await fetchGatewayModels("http://127.0.0.1:8990/anthropic");
    expect(models).toEqual([
      {
        id: "claude-opus-4.8",
        name: "Claude Opus 4.8",
        description: "Experimental preview of Claude Opus 4.8 model",
        rateMultiplier: 1.9,
      },
      {
        id: "claude-sonnet-4.6",
        name: "Claude Sonnet 4.6",
        description: "General purpose model",
        rateMultiplier: 1,
      },
    ]);
  });

  it("carries the real context window from context_length / meta.n_ctx (SA4E-369)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            data: [
              { id: "qwen3-32b", object: "model", context_length: 32768 },
              { id: "qwen-text", object: "model", meta: { n_ctx: 65536 } },
              { id: "no-window" },
            ],
          }),
      })
    );

    const models = await fetchGatewayModels("http://127.0.0.1:1234/v1");
    expect(models).toEqual([
      { id: "qwen3-32b", name: "qwen3-32b", contextWindow: 32768 },
      { id: "qwen-text", name: "qwen-text", contextWindow: 65536 },
      { id: "no-window", name: "no-window" },
    ]);
  });

  it("carries LM Studio 0.3.x max_context_length and loaded_context_length", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            data: [
              { id: "lmstudio-loaded", object: "model", loaded_context_length: 16384 },
              { id: "lmstudio-max", object: "model", max_context_length: 32768 },
            ],
          }),
      })
    );

    const models = await fetchGatewayModels("http://127.0.0.1:1234/v1");
    expect(models).toEqual([
      { id: "lmstudio-loaded", name: "lmstudio-loaded", contextWindow: 16384 },
      { id: "lmstudio-max", name: "lmstudio-max", contextWindow: 32768 },
    ]);
  });

  it("returns null when the gateway responds non-OK", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: () => Promise.resolve({}) }));
    expect(await fetchGatewayModels("http://127.0.0.1:8990/anthropic")).toBeNull();
  });

  it("returns null when fetch throws (gateway unreachable)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    expect(await fetchGatewayModels("http://127.0.0.1:8990/anthropic")).toBeNull();
  });

  it("returns null when the envelope has an empty data array", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ data: [] }) }));
    expect(await fetchGatewayModels("http://127.0.0.1:8990/anthropic")).toBeNull();
  });
});
