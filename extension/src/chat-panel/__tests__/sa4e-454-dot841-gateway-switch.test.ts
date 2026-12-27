/**
 * SA4E-454 dot 8.4.1 — Muc 3 (stale gateway capture + window probe on a switch).
 *
 * LIVE EVIDENCE (dogfood 2026-12-16 11:40): switching the Chat Picker from
 * `Bonsai-8B` to `qwen-text` (same provider lmstudio) left the first-winner
 * `providerContext` pinned at Bonsai-8B — ALL 13/13 spawned subagents still ran
 * `Bonsai-8B:Q1_0`. The fix: `applyExplicitModelSwitch` ALWAYS resets the
 * gateway capture + the context-window probe, the COORDINATOR host re-captures
 * with force (workers keep first-winner so they can never overwrite the
 * coordinator's credentials), and the open tab's cached host receives the new
 * model via `setModelId` (dot 8.3.1: no useless evict).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockVars } = vi.hoisted(() => ({
  mockVars: {
    config: {} as Record<string, unknown>,
    updates: [] as Array<{ key: string; value: unknown }>,
    evict: [] as Array<[string, string | undefined]>,
    cachedHost: { setModelId: vi.fn(async () => true) },
  },
}));

vi.mock("vscode", () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockVars.config ? mockVars.config[k] : d),
      update: vi.fn(async (k: string, v: unknown) => { mockVars.config[k] = v; mockVars.updates.push({ key: k, value: v }); }),
      inspect: vi.fn(() => undefined),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
}));

vi.mock("../../pi-workflow/pi-provider-config-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../pi-workflow/pi-provider-config-bridge")>();
  return { ...actual, invalidateProviderTurnConfigCache: vi.fn() };
});

vi.mock("../../pi-workflow/session-host/registry", () => ({
  evictSessionHost: vi.fn((root: string, tabId: string | undefined) => { mockVars.evict.push([root, tabId]); }),
  // A provider/profile change evicts EVERY tab's host ('*' = all tabs of the workspace).
  evictAllSessionHosts: vi.fn((root: string) => { mockVars.evict.push([root, '*']); return 1; }),
  getSessionHost: vi.fn(async () => mockVars.cachedHost),
}));

vi.mock("../../services/ProviderConfigService", () => ({
  ProviderConfigService: class {
    async setActiveProfile(id: string) { return { success: true, activeProfileId: id }; }
    async getProfileById() { return null; }
  },
}));

import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import {
  getProviderContext, resetProviderContext, setProviderContext,
} from "../../pi-workflow/peer/session-gateway-state";
import { getSessionHostGatewayContext, setSessionHostGatewayContext } from "../../pi-workflow/peer/session-gateway";

function engineStub() {
  return {
    getActiveTabId: () => "tab-1",
    setLlmProvider: vi.fn(),
    contextProbeState: { probeDone: true, detectedWindow: 17664, attempts: 1 },
  } as any;
}

function deps(engine: unknown) {
  return {
    getEngine: () => engine, secrets: {} as any, globalState: undefined,
    workspaceRoot: "/ws", refresh: () => undefined,
  };
}

const STALE_CTX = {
  providerId: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", apiKey: undefined,
  configuredModelId: "Bonsai-8B:Q1_0", mcpBridge: {}, nCtxDetected: 17664,
};
/** The coordinator host's FRESH capture after the switch (qwen-text, 32K). */
const FRESH_COORD = {
  providerId: "lmstudio", baseUrl: STALE_CTX.baseUrl, configuredModelId: "qwen-text",
  mcpBridge: {}, nCtxDetected: 32768,
};
/** A WORKER host capture (old model + own credentials — must never win). */
const WORKER_CAPTURE = {
  providerId: "lmstudio", baseUrl: STALE_CTX.baseUrl, apiKey: "worker-key",
  configuredModelId: "Bonsai-8B:Q1_0", mcpBridge: {}, nCtxDetected: 17664,
};

describe("SA4E-454 dot 8.4.1 Muc 3 — a switch ends the stale gateway capture + probe", () => {
  beforeEach(() => {
    mockVars.config = { "llm.provider": "lmstudio", "llm.model": "Bonsai-8B:Q1_0" };
    mockVars.updates = []; mockVars.evict = [];
    mockVars.cachedHost.setModelId.mockClear();
    resetProviderContext();
    setProviderContext({ ...STALE_CTX });
  });

  it("Bonsai-8B first-winner → applyExplicitModelSwitch('qwen-text') RESETS the probe + moves the cached host", async () => {
    const engine = engineStub();
    await applyExplicitModelSwitch({ model: "qwen-text", providerId: "lmstudio" }, "lmstudio", deps(engine));
    // 1. dot 8.5 Muc 7.4: a SAME-provider switch KEEPS the capture (baseUrl/
    //    bridge/credentials survive) but with the NEW model + a cleared nCtx
    //    (the probe re-detects the new model's window).
    const kept = getSessionHostGatewayContext();
    expect(kept?.configuredModelId).toBe("qwen-text");
    expect(kept?.nCtxDetected).toBeUndefined();
    expect(getProviderContext()?.configuredModelId).toBe("qwen-text");
    // 2. the window probe is reset — detectContextWindowEarly() re-detects n_ctx.
    expect(engine.contextProbeState.probeDone).toBe(false);
    expect(engine.contextProbeState.detectedWindow).toBeUndefined();
    // 3. same provider ⇒ NO evict (dot 8.3.1 contract kept)…
    expect(mockVars.evict).toHaveLength(0);
    // …but the OPEN tab's cached host still receives the new model.
    expect(mockVars.cachedHost.setModelId).toHaveBeenCalledWith("qwen-text");
    // 4. the chosen model was persisted.
    expect(mockVars.updates).toContainEqual({ key: "llm.model", value: "qwen-text" });
  });

  it("Coordinator host re-capture (force) overwrites model; worker capture does NOT (credentials kept)", () => {
    // the coordinator's new host (non-worker) re-captures with force:
    setSessionHostGatewayContext({ ...FRESH_COORD }, { force: true });
    expect(getSessionHostGatewayContext()?.configuredModelId).toBe("qwen-text");
    expect(getSessionHostGatewayContext()?.nCtxDetected).toBe(32768);
    // a WORKER host capture (no force — first-winner) never overwrites the
    // coordinator's model, and never leaks its own credentials:
    setProviderContext({ ...WORKER_CAPTURE });
    const ctx = getSessionHostGatewayContext();
    expect(ctx?.configuredModelId).toBe("qwen-text");
    expect(ctx?.apiKey).toBeUndefined();
    expect(ctx?.nCtxDetected).toBe(32768);
  });

  it("force fills a missing onContextUsage sink from the old capture (dot 8 behaviour kept)", () => {
    setSessionHostGatewayContext(
      { providerId: "lmstudio", configuredModelId: "qwen-2", mcpBridge: {}, nCtxDetected: 32768,
        onContextUsage: (() => undefined) as never },
      { force: true },
    );
    expect(getSessionHostGatewayContext()?.configuredModelId).toBe("qwen-2");
  });
});