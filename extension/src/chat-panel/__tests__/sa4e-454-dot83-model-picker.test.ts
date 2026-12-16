// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.3 Muc 3 — the multi-provider Chat Model Picker:
 *  - getStaticModels NEVER falls back to anthropic ([] for nvidia);
 *  - collectConnectedModels aggregates the models of EVERY connected
 *    provider/profile (nvidia + lmstudio + openrouter) with real labels and
 *    a per-provider fallback (never another provider's catalog);
 *  - ChatModelManager.sendModels sends the aggregated list + selectedProfileId;
 *  - the popup groups by provider label, keys (profileId, providerId, id)
 *    survive duplicate model ids, and Ctrl+A posts chat:openSettings.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    secrets: {} as Record<string, string>,
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async () => undefined),
    })),
  },
}));

import { getStaticModels } from "../chat-models";
import { collectConnectedModels } from "../connected-providers-models";
import { ChatModelManager } from "../ChatModelManager";

const PROFILE_KEY = "sdlcAgents.llm.profiles";
const ACTIVE_KEY = "sdlcAgents.llm.activeProfileId";

function fakeSecrets(): any {
  return {
    get: async (k: string) => mockVars.secrets[k],
    store: async () => undefined,
    delete: async () => undefined,
    onDidChange: () => ({ dispose: () => undefined }),
  };
}

function fakeMemento(profiles: any[], activeId: string): any {
  const data: Record<string, unknown> = { [PROFILE_KEY]: profiles, [ACTIVE_KEY]: activeId };
  return {
    get: <T,>(k: string, d: T) => (k in data ? (data[k] as T) : d),
    update: async (k: string, v: unknown) => { data[k] = v; },
    keys: () => Object.keys(data),
    setKeysForSync: () => undefined,
  };
}

const THREE_PROFILES = [
  { id: "nv", label: "Nvidia", provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b", useDefaultUrl: true, lastTestStatus: "connected" },
  { id: "lm", label: "LM Studio", provider: "lmstudio", model: "local-model", useDefaultUrl: true, lastTestStatus: "connected" },
  { id: "or", label: "OpenRouter", provider: "openrouter", model: "x/y", useDefaultUrl: true, lastTestStatus: "connected" },
];

describe("SA4E-454 dot 8.3 Muc 3 — static catalog no anthropic fallback", () => {
  it("getStaticModels('nvidia') is [] (no Claude catalog leak)", () => {
    expect(getStaticModels("nvidia")).toEqual([]);
    expect(getStaticModels("google")).toEqual([]);
    expect(getStaticModels("anthropic").length).toBeGreaterThan(0);
  });
});

describe("SA4E-454 dot 8.3 Muc 3 — collectConnectedModels aggregation", () => {
  let fetchMock: any;
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia" };
    mockVars.secrets = { "sdlcAgents.nvidiaApiKey": "nv-key" };
    fetchMock = vi.fn(async (url: string) => {
      if (url.includes("api.nvidia.com") || url.includes("integrate.api.nvidia.com")) {
        return { ok: true, json: async () => ({ data: [{ id: "nvidia/nemotron-3-ultra-550b-a55b" }] }) };
      }
      if (url.includes("localhost:1234")) {
        return { ok: true, json: async () => ({ data: [{ id: "qwen3-coder" }] }) };
      }
      if (url.includes("openrouter.ai")) {
        return { ok: true, json: async () => ({ data: [{ id: "openai/gpt-4o" }] }) };
      }
      return { ok: false, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("3 connected providers → 3 groups with labels + selectedProfileId", async () => {
    const result = await collectConnectedModels({ secrets: fakeSecrets(), globalState: fakeMemento(THREE_PROFILES, "nv") });
    const ids = result.models.map((m) => m.providerId);
    expect(ids).toContain("nvidia");
    expect(ids).toContain("lmstudio");
    expect(ids).toContain("openrouter");
    const nvidia = result.models.find((m) => m.providerId === "nvidia");
    expect(nvidia?.provider).toBe("Nvidia"); // registry label, not lowercase id
    expect(nvidia?.profileId).toBe("nv");
    expect(result.selectedProfileId).toBe("nv");
    // NO cross-provider contamination: no Claude model under nvidia
    expect(result.models.some((m) => m.providerId === "nvidia" && m.id.includes("claude"))).toBe(false);
  });

  it("fetch failure falls back to the OWN catalog + configured model only", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    const result = await collectConnectedModels({ secrets: fakeSecrets(), globalState: fakeMemento(THREE_PROFILES, "nv") });
    const nvidia = result.models.filter((m) => m.providerId === "nvidia");
    // nvidia has no static catalog → only its configured model
    expect(nvidia.map((m) => m.id)).toEqual(["nvidia/nemotron-3-ultra-550b-a55b"]);
    expect(nvidia[0]?.profileId).toBe("nv");
  });
});

describe("SA4E-454 dot 8.3 Muc 3 — ChatModelManager sends the aggregated list", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "nvidia/nemotron-3-ultra-550b-a55b" };
    mockVars.secrets = { "sdlcAgents.nvidiaApiKey": "nv-key" };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [{ id: "nvidia/nemotron-3-ultra-550b-a55b" }] }) })));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sendModels posts chat:models with every connected provider + selectedProfileId", async () => {
    const sent: any[] = [];
    const mgr = new ChatModelManager((m) => sent.push(m), fakeSecrets(), fakeMemento(THREE_PROFILES, "nv"));
    await mgr.sendModels();
    expect(sent).toHaveLength(1);
    const msg = sent[0];
    expect(msg.type).toBe("chat:models");
    const providers = new Set(msg.models.map((m: any) => m.providerId));
    expect(providers.has("nvidia")).toBe(true);
    expect(providers.has("lmstudio")).toBe(true);
    expect(providers.has("openrouter")).toBe(true);
    expect(msg.selectedProfileId).toBe("nv");
  });
});

// The popup (jsdom) tests live in sa4e-454-dot83-model-picker-popup.test.ts
// (the ≤200-line file standard).
