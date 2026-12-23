/**
 * SA4E-454 dot 8.3.2 — the two P0 regressions from UAT 07:29:46:
 *  - a `.vscode/settings.json` workspace pin (`sdlcAgents.llm.provider: nvidia`)
 *    SHADOWED every Global-only write, so the chat picker "switched" to LMStudio
 *    but the turn still ran nvidia → 404. writeLlmSetting now mirrors the write
 *    into the workspace scope, and applyExplicitModelSwitch really flips the
 *    provider (setLlmProvider + evictSessionHost fire).
 *  - resolveModelForProvider silently swapped an explicit missing model for
 *    models[0] (bigcode/starcoder2-15b → 404). It must now fail LOUDLY.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    workspaceOverrides: {} as Record<string, unknown>,
    updates: [] as Array<{ key: string; value: unknown; target: number }>,
    evict: [] as Array<[string, string | undefined]>,
    invalidated: 0,
    profiles: [] as any[],
    activeId: "",
    setActive: [] as string[],
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async (k: string, v: unknown, target: number) => {
        mockVars.config[k] = v;
        mockVars.updates.push({ key: k, value: v, target });
      }),
      inspect: vi.fn((k: string) =>
        k in mockVars.workspaceOverrides ? { workspaceValue: mockVars.workspaceOverrides[k] } : undefined),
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

vi.mock("../../mcp/providers", () => ({ createLlmProvider: vi.fn(() => ({ dispose: () => undefined })) }));

vi.mock("../../services/ProviderConfigService", () => ({
  ProviderConfigService: class {
    async getProfileRows() { return mockVars.profiles; }
    async setActiveProfile(id: string) { mockVars.setActive.push(id); mockVars.activeId = id; return { success: true, activeProfileId: id }; }
    async getProfileById(id: string) { return mockVars.profiles.find((p: any) => p.id === id) ?? null; }
  },
}));

import { writeLlmSetting } from "../../config/write-llm-setting";
import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import { resolveModelForProvider } from "../../pi-workflow/session-host/model-resolution";

function memento(): any {
  const data: Record<string, unknown> = { "sdlcAgents.llm.activeProfileId": mockVars.activeId };
  return {
    get: <T,>(k: string, d: T) => (k in data ? (data[k] as T) : d),
    update: async (k: string, v: unknown) => { data[k] = v; mockVars.activeId = (v as string) || ""; },
    keys: () => Object.keys(data), setKeysForSync: () => undefined,
  };
}

/** A fake ModelRuntime listing `listed` ids. */
function fakeRuntime(listed: string[]): any {
  return {
    getModel: (_p: string, id: string) => (listed.includes(id) ? { id } : undefined),
    getModels: (p?: string) => (p ? listed.map((id) => ({ id })) : []),
  };
}

describe("SA4E-454 dot 8.3.2 — writeLlmSetting defeats a workspace pin", () => {
  beforeEach(() => { mockVars.config = {}; mockVars.workspaceOverrides = {}; mockVars.updates = []; mockVars.evict = []; mockVars.invalidated = 0; mockVars.setActive = []; mockVars.activeId = ""; });

  it("mirrors the write into the Workspace scope when an override exists", async () => {
    mockVars.workspaceOverrides["llm.provider"] = "nvidia"; // the .vscode pin
    await writeLlmSetting("llm.provider", "lmstudio");
    const targets = mockVars.updates.map((u) => u.target);
    expect(targets).toContain(1); // Global
    expect(targets).toContain(2); // Workspace (mirrored)
    expect(mockVars.config["llm.provider"]).toBe("lmstudio");
  });

  it("a Global-only write is NOT mirrored when no override exists", async () => {
    await writeLlmSetting("llm.model", "qwen-text");
    expect(mockVars.updates.map((u) => u.target)).toEqual([1]); // Global only
  });
});

describe("SA4E-454 dot 8.3.2 — applyExplicitModelSwitch flips the provider for real", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "nvidia", "llm.model": "nvidia/x" };
    mockVars.workspaceOverrides = { "llm.provider": "nvidia" }; // workspace pin
    mockVars.updates = []; mockVars.evict = []; mockVars.invalidated = 0; mockVars.setActive = []; mockVars.activeId = "";
    // getProfileRows returns rows keyed by profileId; getProfileById by id — carry both.
    mockVars.profiles = [{ id: "lm", profileId: "lm", provider: "lmstudio", model: "local-model", useDefaultUrl: true, lastTestStatus: "connected" }];
  });

  it("provider switch sticks (getSetting reads lmstudio) + setLlmProvider + evict + activeProfileId sync", async () => {
    const engine = { getActiveTabId: () => "tab-1", setLlmProvider: vi.fn() } as any;
    await applyExplicitModelSwitch(
      { model: "qwen-text", providerId: "lmstudio" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, globalState: memento(), workspaceRoot: "/ws", refresh: () => undefined },
    );
    // the workspace pin no longer shadows the write — the turn config flips.
    const { readProviderTurnConfig } = await import("../../pi-workflow/pi-provider-config-bridge");
    expect(readProviderTurnConfig().providerId).toBe("lmstudio");
    expect(engine.setLlmProvider).toHaveBeenCalledTimes(1);
    expect(mockVars.evict).toEqual([["/ws", "*"]]);
    // the matching lmstudio profile becomes Active (Settings badge consistent).
    expect(mockVars.setActive).toContain("lm");
    expect(mockVars.activeId).toBe("lm");
  });

  it("no matching profile → activeProfileId cleared (no stale Nvidia [Active])", async () => {
    mockVars.profiles = []; // no lmstudio profile
    const engine = { getActiveTabId: () => "tab-1", setLlmProvider: vi.fn() } as any;
    await applyExplicitModelSwitch(
      { model: "qwen-text", providerId: "lmstudio" }, "nvidia",
      { getEngine: () => engine, secrets: {} as any, globalState: memento(), workspaceRoot: "/ws", refresh: () => undefined },
    );
    expect(mockVars.setActive).toHaveLength(0);
    expect(mockVars.activeId).toBe(""); // cleared, not stale
    expect(mockVars.evict).toEqual([["/ws", "*"]]);
  });
});

describe("SA4E-454 dot 8.3.2 — resolveModelForProvider never silently hijacks", () => {
  const LISTED = ["bigcode/starcoder2-15b", "nvidia/nemotron-3-ultra-550b-a55b"];

  it("an explicit missing model THROWS (names model + provider), never models[0]", () => {
    expect(() => resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "qwen-text")).toThrow(/PI_MODEL_UNRESOLVED/);
    expect(() => resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "qwen-text"))
      .toThrow(/qwen-text.*nvidia|nvidia.*qwen-text/s);
  });

  it('raw "" / "auto" still pick the default model (no throw)', () => {
    const def = resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "");
    expect((def as { id: string }).id).toBe("bigcode/starcoder2-15b");
    const auto = resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "auto");
    expect((auto as { id: string }).id).toBe("bigcode/starcoder2-15b");
  });

  it("an explicit model that IS listed resolves; a unique suffix match resolves", () => {
    expect((resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "nvidia/nemotron-3-ultra-550b-a55b") as any).id)
      .toBe("nvidia/nemotron-3-ultra-550b-a55b");
    // unique suffix: "nemotron-3-ultra-550b-a55b" uniquely matches the nvidia model
    expect((resolveModelForProvider(fakeRuntime(LISTED), "nvidia", "nemotron-3-ultra-550b-a55b") as any).id)
      .toBe("nvidia/nemotron-3-ultra-550b-a55b");
  });
});
