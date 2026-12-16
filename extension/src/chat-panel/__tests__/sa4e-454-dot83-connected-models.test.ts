/**
 * SA4E-454 dot 8.3.1 — connected-providers-models (the multi-provider picker):
 *  - nvidia (active + key) + openrouter (key) + lmstudio (local URL) + a
 *    connected nvidia profile + a kiro local-gateway profile ALL reach
 *    /v1/models with the REAL Bearer key;
 *  - a failing provider never leaks ANOTHER provider's configured model;
 *  - the nvidia profile + the flat nvidia entry dedupe to ONE group;
 *  - anthropic on a LOCAL gateway (kiro) fetches /v1/models for real.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockVars, gatewayCalls } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    secrets: {} as Record<string, string>,
  },
  gatewayCalls: [] as Array<{ url: string; auth?: string }>,
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async () => undefined),
    })),
  },
}));

vi.mock("../chat-models-gateway", () => ({
  fetchGatewayModels: vi.fn(async (url: string, auth?: string) => {
    gatewayCalls.push({ url, auth });
    if (url.includes("integrate.api.nvidia.com")) return [{ id: "nvidia/nemotron-3-ultra-550b-a55b", name: "Nemotron" }];
    if (url.includes("openrouter.ai")) return null; // openrouter FAILS on purpose
    if (url.includes("127.0.0.1:8990")) return [{ id: "kiro-auto", name: "Kiro" }];
    if (url.includes("localhost:1234")) return [{ id: "qwen3-coder", name: "Qwen3" }];
    return null;
  }),
}));

import { collectConnectedModels } from "../connected-providers-models";

const PROFILES_KEY = "sdlcAgents.llm.profiles";
const ACTIVE_KEY = "sdlcAgents.llm.activeProfileId";

function fakeSecrets(): any {
  return {
    get: async (k: string) => mockVars.secrets[k],
    store: async () => undefined, delete: async () => undefined,
    onDidChange: () => ({ dispose: () => undefined }),
  };
}

function fakeMemento(profiles: any[], activeId: string): any {
  const data: Record<string, unknown> = { [PROFILES_KEY]: profiles, [ACTIVE_KEY]: activeId };
  return {
    get: <T,>(k: string, d: T) => (k in data ? (data[k] as T) : d),
    update: async (k: string, v: unknown) => { data[k] = v; },
    keys: () => Object.keys(data), setKeysForSync: () => undefined,
  };
}

const NV_PROFILE = { id: "nv-custom", label: "Nvidia custom", provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b", useDefaultUrl: true, lastTestStatus: "connected" };
const KIRO_PROFILE = { id: "kiro-local", label: "Kiro local", provider: "kiro", model: "kiro-auto", baseUrl: "http://127.0.0.1:8990/anthropic", useDefaultUrl: false, lastTestStatus: "connected" };

describe("SA4E-454 dot 8.3.1 — connected providers reach /v1/models with the real key", () => {
  beforeEach(() => {
    gatewayCalls.length = 0;
    mockVars.config = {
      "llm.provider": "nvidia",
      "llm.model": "nvidia/nemotron-3-ultra-550b-a55b",
      "llm.lmstudio.baseUrl": "http://localhost:1234/v1",
    };
    mockVars.secrets = {
      "sdlcAgents.nvidiaApiKey": "nv-key",
      "sdlcAgents.openrouterApiKey": "or-key",
    };
  });

  it("nvidia + openrouter + lmstudio + kiro each fetch their OWN /v1/models with Bearer", async () => {
    const result = await collectConnectedModels({
      secrets: fakeSecrets(),
      globalState: fakeMemento([NV_PROFILE, KIRO_PROFILE], "nv-custom"),
    });
    const urls = gatewayCalls.map((c) => c.url);
    expect(urls).toContain("https://integrate.api.nvidia.com/v1");
    expect(urls).toContain("https://openrouter.ai/api/v1");
    expect(urls).toContain("http://localhost:1234/v1");
    const nv = gatewayCalls.find((c) => c.url.includes("integrate.api.nvidia.com"));
    expect(nv?.auth).toBe("Bearer nv-key");
    const or = gatewayCalls.find((c) => c.url.includes("openrouter.ai"));
    expect(or?.auth).toBe("Bearer or-key");
    expect(result.models.some((m) => m.providerId === "lmstudio")).toBe(true);
  });

  it("anthropic on a LOCAL gateway (kiro) fetches /v1/models — no static short-circuit", async () => {
    await collectConnectedModels({
      secrets: fakeSecrets(),
      globalState: fakeMemento([NV_PROFILE, KIRO_PROFILE], "nv-custom"),
    });
    expect(gatewayCalls.map((c) => c.url)).toContain("http://127.0.0.1:8990/anthropic");
  });

  it("a failing provider (openrouter) never leaks the active provider's configured model", async () => {
    const result = await collectConnectedModels({
      secrets: fakeSecrets(),
      globalState: fakeMemento([NV_PROFILE, KIRO_PROFILE], "nv-custom"),
    });
    // openrouter returned null → its fallback must NOT contain nvidia's model.
    const openrouterModels = result.models.filter((m) => m.providerId === "openrouter");
    expect(openrouterModels.every((m) => !m.id.includes("nemotron"))).toBe(true);
  });

  it("the nvidia profile + the flat nvidia entry dedupe to ONE group (no doubling)", async () => {
    const result = await collectConnectedModels({
      secrets: fakeSecrets(),
      globalState: fakeMemento([NV_PROFILE, KIRO_PROFILE], "nv-custom"),
    });
    // exactly ONE nvidia source survives dedupe → its single model appears once.
    expect(result.models.filter((m) => m.providerId === "nvidia")).toHaveLength(1);
    expect(result.selectedProfileId).toBe("nv-custom");
  });
});
