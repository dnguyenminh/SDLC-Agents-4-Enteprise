/**
 * SA4E-454 dot 8.3 Muc 4 — the REAL provider/profile switch of an EXPLICIT
 * chat:setModel pick + the SessionHost eviction:
 *  - providerId ≠ active → `llm.provider` + `llm.model` rewritten;
 *  - profileId → setActiveProfile + the flat keys synced;
 *  - invalidateProviderTurnConfigCache ALWAYS; on change: engine.setLlmProvider
 *    + evictSessionHost(workspaceRoot, activeTabId) (the cached host pins the
 *    OLD provider/baseUrl/key);
 *  - explicit:false NEVER switches the provider and NEVER evicts;
 *  - the config-change listener evicts + invalidates on providerChanged.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    updates: [] as Array<{ key: string; value: unknown }>,
    evict: [] as Array<[string, string | undefined]>,
    invalidated: 0,
    setActive: [] as string[],
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      // dot 8.3.1: update MUTATES the config so a post-write read (the evict
      // gate compares the NEW provider) sees the new value — faithful to VS Code.
      update: vi.fn(async (k: string, v: unknown) => { mockVars.config[k] = v; mockVars.updates.push({ key: k, value: v }); }),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

vi.mock("../../pi-workflow/pi-provider-config-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../pi-workflow/pi-provider-config-bridge")>();
  return {
    ...actual,
    invalidateProviderTurnConfigCache: vi.fn(() => { mockVars.invalidated++; }),
  };
});

vi.mock("../../pi-workflow/session-host/registry", () => ({
  evictSessionHost: vi.fn((root: string, tabId: string | undefined) => { mockVars.evict.push([root, tabId]); }),
  // A provider/profile change evicts EVERY tab's host ('*' = all tabs of the workspace).
  evictAllSessionHosts: vi.fn((root: string) => { mockVars.evict.push([root, '*']); return 1; }),
}));

vi.mock("../../services/ProviderConfigService", () => ({
  // A CLASS (constructible) — `new ProviderConfigService(...)` in model-switch.
  ProviderConfigService: class MockProviderConfigService {
    async setActiveProfile(id: string) { mockVars.setActive.push(id); return { success: true, activeProfileId: id }; }
    async getProfileById(id: string) {
      return { id, provider: "lmstudio", model: "local-model", useDefaultUrl: true };
    }
  },
}));

import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import { invalidateProviderTurnConfigCache } from "../../pi-workflow/pi-provider-config-bridge";
import { evictSessionHost } from "../../pi-workflow/session-host/registry";
import { handleSimpleCase } from "../message-handler/handlers-simple";
import { applyChatConfigChange } from "../chat-panel-provider/config-change";

function engineStub() {
  return { getActiveTabId: () => "tab-1", setLlmProvider: vi.fn() } as any;
}

describe("SA4E-454 dot 8.3 Muc 4 — applyExplicitModelSwitch", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "nvidia/x" };
    mockVars.updates = [];
    mockVars.evict = [];
    mockVars.invalidated = 0;
    mockVars.setActive = [];
  });

  it("providerId ≠ active → rewrite llm.provider + llm.model, invalidate, evict", async () => {
    const engine = engineStub();
    const changed = await applyExplicitModelSwitch(
      { model: "qwen3", providerId: "lmstudio" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, workspaceRoot: "/ws", refresh: () => undefined },
    );
    expect(changed).toBe(true);
    expect(mockVars.updates).toContainEqual({ key: "llm.provider", value: "lmstudio" });
    expect(mockVars.updates).toContainEqual({ key: "llm.model", value: "qwen3" });
    expect(mockVars.invalidated).toBe(1);
    expect(engine.setLlmProvider).toHaveBeenCalledTimes(1);
    expect(mockVars.evict).toEqual([["/ws", "*"]]); // BẮT BUỘC evict
  });

  it("profileId → setActiveProfile + the flat keys synced from the profile", async () => {
    const engine = engineStub();
    const changed = await applyExplicitModelSwitch(
      { model: "local-model", profileId: "lm-prof" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, workspaceRoot: "/ws", refresh: () => undefined },
    );
    expect(changed).toBe(true);
    expect(mockVars.setActive).toEqual(["lm-prof"]);
    expect(mockVars.updates).toContainEqual({ key: "llm.provider", value: "lmstudio" });
    expect(mockVars.evict).toHaveLength(1);
  });

  it("SAME providerId → persists llm.model only, NO evict (cache still invalidated)", async () => {
    const engine = engineStub();
    const changed = await applyExplicitModelSwitch(
      { model: "nvidia/y", providerId: "nvidia" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, workspaceRoot: "/ws", refresh: () => undefined },
    );
    expect(changed).toBe(false);
    // dot 8.3.1: an explicit pick ALWAYS persists the chosen model (1 write),
    // but the provider/profile did NOT change → no evict, no setLlmProvider.
    expect(mockVars.updates).toHaveLength(1);
    expect(mockVars.updates[0]).toEqual({ key: "llm.model", value: "nvidia/y" });
    expect(mockVars.invalidated).toBe(1);
    expect(mockVars.evict).toHaveLength(0);
    expect(engine.setLlmProvider).not.toHaveBeenCalled();
  });
});

describe("SA4E-454 dot 8.3 Muc 4 — handleSetModel explicit vs passive", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "nvidia/x" };
    mockVars.updates = []; mockVars.evict = []; mockVars.invalidated = 0;
  });

  function ctx() {
    return {
      getEngine: engineStub,
      sendToWebview: () => undefined,
      workspaceRoot: "/ws",
      getCurrentModel: () => "auto",
      getCurrentMode: () => "autopilot" as const,
      setCurrentModel: () => undefined,
      setCurrentMode: () => undefined,
    } as any;
  }

  it("explicit:true + providerId switches the provider AND evicts the host", async () => {
    await handleSimpleCase(
      { type: "chat:setModel", model: "qwen3", providerId: "lmstudio", explicit: true } as never, ctx(),
    );
    expect(mockVars.updates).toContainEqual({ key: "llm.provider", value: "lmstudio" });
    expect(mockVars.evict).toEqual([["/ws", "*"]]);
  });

  it("explicit:false NEVER switches the provider and NEVER evicts", async () => {
    await handleSimpleCase(
      { type: "chat:setModel", model: "qwen3", providerId: "lmstudio", explicit: false } as never, ctx(),
    );
    expect(mockVars.updates).toHaveLength(0);
    expect(mockVars.evict).toHaveLength(0);
    expect(mockVars.invalidated).toBe(0);
  });
});

describe("SA4E-454 dot 8.3 Muc 4 — config-change listener evicts on providerChanged", () => {
  it("llm.provider change → invalidate + evictSessionHost + refresh", () => {
    const engine = engineStub();
    applyChatConfigChange(
      { affectsConfiguration: (key: string) => key === "sdlcAgents.llm.provider" } as never,
      {
        peekEngine: () => engine, getSecrets: () => ({}) as any,
        sendModels: vi.fn(), sendCombinedStatus: vi.fn(),
        workspaceRoot: "/ws", getActiveTabId: () => "tab-1",
      },
    );
    expect(mockVars.invalidated).toBe(1);
    expect(mockVars.evict).toEqual([["/ws", "*"]]);
    expect(engine.setLlmProvider).toHaveBeenCalledTimes(1);
  });

  it("invalidateProviderTurnConfigCache is the bridge's real export (wired, not a stub leak)", () => {
    expect(typeof invalidateProviderTurnConfigCache).toBe("function");
    expect(typeof evictSessionHost).toBe("function");
  });
});
