/**
 * SA4E-454 dot 8.3.1 — the model-switch regressions the independent review
 * caught:
 *  - the CHosen model wins over the profile's saved model (no snap-back), and
 *    a model-only pick inside the active profile does NOT evict the host;
 *  - the active tab is guarded against ""/"default" (no PI_INVALID_TAB_ID);
 *  - syncFlatFromProfile writes a custom baseUrl to a REGISTERED key (never
 *    `llm.<provider>.baseUrl` for an unregistered id → llmBaseUrl fallback);
 *  - secretsWithExplicitKey falls back to the SAVED key on an empty explicit key.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as vscode from "vscode";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    updates: [] as Array<{ key: string; value: unknown }>,
    evict: [] as Array<[string, string | undefined]>,
    invalidated: 0,
    profile: null as any,
    activeId: "nv",
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async (k: string, v: unknown) => { mockVars.config[k] = v; mockVars.updates.push({ key: k, value: v }); }),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

vi.mock("../../pi-workflow/pi-provider-config-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../pi-workflow/pi-provider-config-bridge")>();
  return { ...actual, invalidateProviderTurnConfigCache: vi.fn(() => { mockVars.invalidated++; }) };
});

vi.mock("../../pi-workflow/session-host/registry", () => ({
  evictSessionHost: vi.fn((root: string, tabId: string | undefined) => { mockVars.evict.push([root, tabId]); }),
  // A provider/profile change evicts EVERY tab's host ('*' = all tabs of the workspace).
  evictAllSessionHosts: vi.fn((root: string) => { mockVars.evict.push([root, '*']); return 1; }),
}));

vi.mock("../../services/ProviderConfigService", () => ({
  ProviderConfigService: class {
    async setActiveProfile(id: string) { return { success: true, activeProfileId: id }; }
    async getProfileById() { return mockVars.profile; }
  },
}));

import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import { syncFlatFromProfile } from "../../panels/settings/settings-provider-sync";
import { secretsWithExplicitKey } from "../../services/llm-probe";
import { llmSecretKey } from "../../config/llm-secret-keys";

function engineStub(tabId: string | undefined) {
  return { getActiveTabId: () => tabId, setLlmProvider: vi.fn() } as any;
}

function memento(): any {
  const data: Record<string, unknown> = { "sdlcAgents.llm.activeProfileId": mockVars.activeId };
  return {
    get: <T,>(k: string, d: T) => (k in data ? (data[k] as T) : d),
    update: async (k: string, v: unknown) => { data[k] = v; },
    keys: () => Object.keys(data), setKeysForSync: () => undefined,
  };
}

describe("SA4E-454 dot 8.3.1 — chosen model wins + no useless evict", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "nvidia/nemotron-3-ultra-550b-a55b" };
    mockVars.updates = []; mockVars.evict = []; mockVars.invalidated = 0;
    mockVars.profile = { id: "nv", provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b", useDefaultUrl: true };
    mockVars.activeId = "nv";
  });

  it("picking another model in the SAME active profile → llm.model = chosen, NO evict", async () => {
    const engine = engineStub("tab-1");
    await applyExplicitModelSwitch(
      { model: "meta/llama-3.3-70b-instruct", profileId: "nv" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, globalState: memento(), workspaceRoot: "/ws", refresh: () => undefined },
    );
    // the CHOSEN model wins — NOT snapped back to the saved nemotron model.
    expect(mockVars.updates).toContainEqual({ key: "llm.model", value: "meta/llama-3.3-70b-instruct" });
    expect(mockVars.updates.find((u) => u.key === "llm.model")?.value).toBe("meta/llama-3.3-70b-instruct");
    // provider/profile unchanged → no evict, no setLlmProvider.
    expect(mockVars.evict).toHaveLength(0);
    expect(engine.setLlmProvider).not.toHaveBeenCalled();
    // the cache IS invalidated (syncFlatFromProfile + applyExplicitModelSwitch).
    expect(mockVars.invalidated).toBeGreaterThanOrEqual(1);
  });

  it("picking a model of ANOTHER profile → provider+model+activeProfile sync, evict", async () => {
    mockVars.profile = { id: "lm", provider: "lmstudio", model: "local-model", useDefaultUrl: true };
    const engine = engineStub("tab-1");
    await applyExplicitModelSwitch(
      { model: "qwen3", profileId: "lm" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, globalState: memento(), workspaceRoot: "/ws", refresh: () => undefined },
    );
    expect(mockVars.updates).toContainEqual({ key: "llm.provider", value: "lmstudio" });
    expect(mockVars.updates).toContainEqual({ key: "llm.model", value: "qwen3" });
    expect(engine.setLlmProvider).toHaveBeenCalledTimes(1);
    expect(mockVars.evict).toEqual([["/ws", "*"]]);
  });

  it('activeTabId "" / "default" → every tab is evicted by workspace (no PI_INVALID_TAB_ID)', async () => {
    mockVars.profile = { id: "lm", provider: "lmstudio", model: "local-model", useDefaultUrl: true };
    for (const tabId of ["", "default"]) {
      mockVars.evict = [];
      const engine = engineStub(tabId);
      await applyExplicitModelSwitch(
        { model: "qwen3", profileId: "lm" }, "nvidia",
        { getEngine: () => engine, secrets: {} as any, globalState: memento(), workspaceRoot: "/ws", refresh: () => undefined },
      );
      expect(mockVars.evict).toEqual([["/ws", "*"]]);
      expect(engine.setLlmProvider).toHaveBeenCalledTimes(1); // provider still rebuilt
    }
  });
});

describe("SA4E-454 dot 8.3.1 — syncFlatFromProfile baseUrl + secret fallback", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "x" };
    mockVars.updates = [];
  });

  it("nvidia (no registered baseUrl key) → llmBaseUrl, NEVER llm.nvidia.baseUrl", async () => {
    await syncFlatFromProfile({ provider: "nvidia", model: "x", baseUrl: "http://custom-nv", useDefaultUrl: false });
    const keys = mockVars.updates.map((u) => u.key);
    expect(keys).not.toContain("llm.nvidia.baseUrl");
    expect(mockVars.updates).toContainEqual({ key: "llmBaseUrl", value: "http://custom-nv" });
  });

  it("lmstudio (registered key) → llm.lmstudio.baseUrl", async () => {
    await syncFlatFromProfile({ provider: "lmstudio", model: "x", baseUrl: "http://custom-lm", useDefaultUrl: false });
    expect(mockVars.updates).toContainEqual({ key: "llm.lmstudio.baseUrl", value: "http://custom-lm" });
  });

  it("secretsWithExplicitKey: an EMPTY explicit key falls back to the SAVED key", async () => {
    const saved = "nv-saved-key";
    const secrets = {
      get: async (k: string) => (k === llmSecretKey("nvidia") ? saved : undefined),
      store: async () => undefined, delete: async () => undefined, onDidChange: undefined as any,
    } as unknown as vscode.SecretStorage;
    const wrapped = secretsWithExplicitKey(secrets, "nvidia", { explicitApiKey: "" });
    expect(await wrapped.get(llmSecretKey("nvidia"))).toBe(saved);
  });
});
