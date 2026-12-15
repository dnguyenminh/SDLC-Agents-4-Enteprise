/**
 * SA4E-445 Vòng 6.2.2 (HM7 — SERVED WINDOW DETECTION) — the acceptance suite.
 *
 * THE MEASURED DEFECT THIS SUITE PINS:
 *   llama.cpp `/v1/models` reports `context_length` = `n_ctx_train` (the TRAIN
 *   window, e.g. 262144) while `meta.n_ctx` = the real per-slot SERVED limit
 *   (e.g. 16384 — exactly the value its own HTTP 400 quotes: "exceeds the
 *   available context size (16384 tokens)"). The detector used to read
 *   `context_length` FIRST ⇒ `resolveContextBudget` believed a 262144-token
 *   server ⇒ no compaction ⇒ the prompt overflowed the real 16384 window.
 *
 * The AC ids are in the test names ⇒ the mutation proof can name the target.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLocalContextWindow, extractModelContextWindow } from "../openai-model-detect";
import type { LocalModelEntry } from "../openai-model-detect";
import {
  AVAILABLE_MODELS, DEFAULT_MODELS, fetchGatewayModels, getDefaultModel, getStaticModels,
} from "../../../chat-panel/chat-models";

/** The llama.cpp /v1/models payload of the live qwen-text server. */
const LLAMA_CPP_PAYLOAD: LocalModelEntry = {
  id: "qwen-text",
  context_length: 262144,
  meta: { n_ctx: 16384, n_ctx_train: 262144, n_embd: 4096 },
  status: {
    value: "loaded",
    args: ["--ctx-size", "65536", "--kv-unified-per-slot", "16384"],
  },
} as LocalModelEntry;

/** A model payload carrying EVERY window signal at once (the priority chain). */
function allSignals(overrides: Partial<LocalModelEntry> = {}): LocalModelEntry {
  return {
    id: "qwen-text",
    loaded_context_length: 16384,
    max_context_length: 32768,
    meta: { n_ctx: 8192 },
    context_length: 262144,
    max_model_len: 4096,
    ...overrides,
  };
}

/** Mock the gateway: `/v1/models` → `models`; `/api/v0/models` → empty. */
function mockModelsResponse(models: unknown[]): typeof fetch {
  const handler = vi.fn(async (input: unknown) => {
    const data = String(input).includes("/api/v0/models") ? [] : models;
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  return handler as unknown as typeof fetch;
}

describe("SA4E-445 HM7 — AC-1..AC-5 — the served window of the local server", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; });

  it("(AC-1) the llama.cpp served window (meta.n_ctx) wins over context_length (n_ctx_train)", async () => {
    globalThis.fetch = mockModelsResponse([LLAMA_CPP_PAYLOAD]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1235/v1", "qwen-text")).toBe(16384);
    expect(extractModelContextWindow(LLAMA_CPP_PAYLOAD)).toBe(16384);
  });

  it("(AC-2) the LM Studio loaded_context_length still wins (no regression)", async () => {
    const payload = { id: "qwen-text", loaded_context_length: 16384, max_context_length: 32768, context_length: 8192 };
    globalThis.fetch = mockModelsResponse([payload]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(16384);
    expect(extractModelContextWindow(payload)).toBe(16384);
  });

  it("(AC-3) a lone context_length (vLLM / OpenRouter) is still returned", async () => {
    const payload = { id: "qwen3-32b", context_length: 32768 };
    globalThis.fetch = mockModelsResponse([payload]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(32768);
    expect(extractModelContextWindow(payload)).toBe(32768);
  });

  it("(AC-4) a payload without any window signal stays undefined", async () => {
    globalThis.fetch = mockModelsResponse([{ id: "bare" }]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBeUndefined();
    expect(extractModelContextWindow({ id: "bare" })).toBeUndefined();
  });

  it("(AC-5) the --ctx-size launch arg is the LAST fallback (the whole KV pool)", async () => {
    const payload = { id: "qwen-text", status: { value: "loaded", args: ["--ctx-size", "65536"] } };
    globalThis.fetch = mockModelsResponse([payload]);
    expect(await detectLocalContextWindow("http://127.0.0.1:1234/v1")).toBe(65536);
    expect(extractModelContextWindow(payload)).toBe(65536);
  });
});

describe("SA4E-445 HM7 — AC-6/AC-7 — the window shown in the Chat Panel dropdown", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("(AC-6) the webview catalog shows the served window (meta.n_ctx over context_length)", async () => {
    vi.stubGlobal("fetch", mockModelsResponse([
      { id: "qwen-text", context_length: 262144, meta: { n_ctx: 16384 } },
    ]));
    const models = await fetchGatewayModels("http://127.0.0.1:1235/v1");
    expect(models?.find((m) => m.id === "qwen-text")?.contextWindow).toBe(16384);
  });

  it("(AC-7) the LM Studio and the lone context_length windows are unchanged", async () => {
    vi.stubGlobal("fetch", mockModelsResponse([
      { id: "lmstudio-loaded", loaded_context_length: 16384 },
      { id: "vllm", context_length: 32768 },
    ]));
    const models = await fetchGatewayModels("http://127.0.0.1:1234/v1");
    expect(models?.find((m) => m.id === "lmstudio-loaded")?.contextWindow).toBe(16384);
    expect(models?.find((m) => m.id === "vllm")?.contextWindow).toBe(32768);
  });
});

describe("SA4E-445 HM7 — AC-8 — the whole priority chain", () => {
  it("(AC-8) loaded > max > meta.n_ctx > context_length > max_model_len", () => {
    expect(extractModelContextWindow(allSignals())).toBe(16384);
    expect(extractModelContextWindow(allSignals({ loaded_context_length: undefined }))).toBe(32768);
    expect(extractModelContextWindow(allSignals({ loaded_context_length: undefined, max_context_length: undefined }))).toBe(8192);
    expect(extractModelContextWindow(allSignals({ loaded_context_length: undefined, max_context_length: undefined, meta: undefined }))).toBe(262144);
    expect(extractModelContextWindow(allSignals({ loaded_context_length: undefined, max_context_length: undefined, meta: undefined, context_length: undefined }))).toBe(4096);
  });
});

/** The EXACT model ids per provider of the static catalog (SA4E-445 HM7 AC-9). */
const EXPECTED_CATALOG_IDS: Record<string, string[]> = {
  kiro: ["auto", "claude-opus-4-8", "claude-opus-4-7", "claude-sonnet-4-6", "claude-sonnet-4-5-20250929", "claude-sonnet-4-20250514", "claude-haiku-4-5-20251001", "deepseek-v3-2", "minimax-m2-5"],
  anthropic: ["claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-4-6", "claude-sonnet-4-5-20250929", "claude-sonnet-4-20250514", "claude-haiku-4-5-20251001", "deepseek-v3-2", "minimax-m2-5"],
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "o1", "o1-mini", "o3", "o3-mini", "o4-mini"],
  ollama: ["llama3.1", "llama3.2", "codellama", "mistral", "mixtral", "deepseek-coder-v2", "qwen2.5-coder"],
  onnx: ["phi-3-mini", "smollm2-360m"],
  lmstudio: ["local-model", "qwen2.5-coder-32b", "deepseek-coder-v2-lite", "codellama-34b", "mistral-7b", "llama-3.1-8b", "phi-3-medium"],
  openrouter: ["anthropic/claude-sonnet-4", "anthropic/claude-opus-4", "anthropic/claude-haiku-4", "openai/gpt-4o", "openai/o3", "openai/o4-mini", "google/gemini-2.5-pro", "google/gemini-2.5-flash", "deepseek/deepseek-r1", "deepseek/deepseek-v3", "meta-llama/llama-4-maverick", "qwen/qwen3-235b"],
};

/** The EXACT default model id per provider (SA4E-445 HM7 AC-10). */
const EXPECTED_DEFAULT_MODELS = {
  anthropic: "claude-sonnet-4-20250514",
  kiro: "auto",
  openai: "gpt-4o",
  ollama: "llama3.1",
  onnx: "phi-3-mini",
  lmstudio: "local-model",
  openrouter: "anthropic/claude-sonnet-4",
};

describe("SA4E-445 HM7 — AC-9..AC-12 — the static catalog survived the module split", () => {
  it("(AC-9) AVAILABLE_MODELS carries EXACTLY the HEAD model ids per provider", () => {
    expect(Object.keys(AVAILABLE_MODELS).sort()).toEqual(Object.keys(EXPECTED_CATALOG_IDS).sort());
    for (const [provider, ids] of Object.entries(EXPECTED_CATALOG_IDS)) {
      expect(AVAILABLE_MODELS[provider].map((m) => m.id)).toEqual(ids);
    }
    const opus = AVAILABLE_MODELS.anthropic.find((m) => m.id === "claude-opus-4-6");
    expect(opus).toEqual({ id: "claude-opus-4-6", name: "Claude Opus 4.6", rateMultiplier: 2.2 });
    expect(AVAILABLE_MODELS.ollama.find((m) => m.id === "deepseek-coder-v2")?.name).toBe("DeepSeek Coder v2");
  });

  it("(AC-10) DEFAULT_MODELS is deep-equal to the expected 7 providers", () => {
    expect(DEFAULT_MODELS).toEqual(EXPECTED_DEFAULT_MODELS);
  });

  it("(AC-11) getStaticModels returns the catalog; unknown providers get [] (SA4E-454 dot 8.3 — no anthropic fallback)", () => {
    expect(getStaticModels("anthropic")).toEqual(AVAILABLE_MODELS.anthropic);
    expect(getStaticModels("no-such-provider")).toEqual([]);
    expect(getDefaultModel("anthropic")).toBe("claude-sonnet-4-20250514");
  });

  it("(AC-12) the public API of chat-models.ts is still complete", () => {
    expect(typeof AVAILABLE_MODELS).toBe("object");
    expect(typeof DEFAULT_MODELS).toBe("object");
    expect(typeof getStaticModels).toBe("function");
    expect(typeof getDefaultModel).toBe("function");
    expect(typeof fetchGatewayModels).toBe("function");
  });
});
