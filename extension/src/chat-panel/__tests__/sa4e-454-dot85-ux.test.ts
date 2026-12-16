// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.5 — Muc 7 (jsdom + unit): the 4 UX fixes from the dogfood
 * screenshots + the 8.4.1 boundary: (1) spawned tabs inherit the parent's
 * window+model (no more "0 / 128K" + a wrong model name); (2) the context
 * gauge moves WHILE streaming "Thinking..." and snaps back on the truth;
 * (3) the ≥95% toast stays visible across 96%→97% ticks; (4) a same-tab model
 * switch keeps the gateway capture with the NEW model.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";
import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import { setSessionHostGatewayContext, getSessionHostGatewayContext } from "../../pi-workflow/peer/session-gateway";
import { resetProviderContext } from "../../pi-workflow/peer/session-gateway-state";

describe("SA4E-454 dot 8.5 Muc 7.1 — spawned tabs inherit window + model", () => {
  beforeEach(() => { installChatDom(); });

  it("createTabFromHost inherits parentTab.maxTokens (32768) + parentTab.model (qwen-text)", () => {
    const S = loadChatModules() as Record<string, any>;
    const root = S.activeTabId;
    S.getTab(root).maxTokens = 32768;
    S.getTab(root).model = "qwen-text";
    S.currentMaxTokens = 32768;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, role: "dev-agent" } });
    const tab = S.getTab("w1");
    expect(tab.maxTokens).toBe(32768);
    expect(tab.model).toBe("qwen-text");
    expect(S.fmtCompactTokens(0, tab.maxTokens)).toBe("0 / 32.8K (0%)");
  });

  it("an UNKNOWN window renders '0 / —' — never a fake 128K", () => {
    const S = loadChatModules() as Record<string, any>;
    expect(S.fmtCompactTokens(0, 0)).toBe("0 / \u2014");
    expect(S.fmtCompactTokens(0, undefined)).toBe("0 / \u2014");
    expect(S.fmtCompactTokens(35100, 128000)).toBe("35.1K / 128K (27%)");
  });

  it("createNewTab inherits the active tab's window + S.currentMaxTokens", () => {
    const S = loadChatModules() as Record<string, any>;
    S.getTab(S.activeTabId).maxTokens = 32768;
    S.currentMaxTokens = 32768;
    S.createNewTab();
    expect(S.tabs[S.tabs.length - 1].maxTokens).toBe(32768);
  });
});

describe("SA4E-454 dot 8.5 Muc 7.2/7.3 — live stream gauge + the ≥95% toast", () => {
  beforeEach(() => { installChatDom(); });

  it("streaming moves the gauge (~1 tok / 4 chars, throttled) and the truth snaps it back", () => {
    const S = loadChatModules() as Record<string, any>;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, role: "dev-agent" } });
    // the harness does NOT load chat-stream.js — the gauge test stubs the renderer.
    S.handleStreamChunk = function () { /* jsdom stub */ };
    const tab = S.getTab("w1");
    tab.tokenCount = 10000;
    tab.maxTokens = 32768;
    S.routeStreamEvent({ type: "chat:streamChunk", originTabId: "w1", content: "x".repeat(8000) });
    expect(tab.tokenCount).toBe(10000 + 2000); // ~1 tok / 4 chars
    S.handleContextUpdate({ tabId: "w1", tokenCount: 10100, maxTokens: 32768 }); // the server truth
    expect(tab.tokenCount).toBe(10100);
    expect(tab._liveStreamChars).toBe(0);
  });

  it("the toast STAYS visible at 96%→97% (lastThreshold full) and hides at 0%", () => {
    const S = loadChatModules() as Record<string, any>;
    const toast = document.getElementById("context-toast") as HTMLElement;
    S.lastThreshold = "safe";
    S.updateContextIcon(31500, 32768); // 96% — appears
    expect(toast.classList.contains("visible")).toBe(true);
    S.lastThreshold = "full";
    S.updateContextIcon(31800, 32768); // 97% — the NEXT tick keeps it
    expect(toast.classList.contains("visible")).toBe(true);
    S.updateContextIcon(0, 32768); // a fresh 0% tab hides it
    expect(toast.classList.contains("visible")).toBe(false);
  });
});

describe("SA4E-454 dot 8.5 Muc 7.4 — a same-tab model switch KEEPS the capture", () => {
  beforeEach(() => { resetProviderContext(); });

  it("same provider: baseUrl/bridge survive with configuredModelId = qwen-text (force)", async () => {
    setSessionHostGatewayContext({
      providerId: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1", configuredModelId: "Bonsai-8B:Q1_0",
      mcpBridge: {} as never, nCtxDetected: 17664,
    });
    const engine = { getActiveTabId: () => "default", setLlmProvider: vi.fn(), contextProbeState: { probeDone: true, detectedWindow: 17664 } } as never;
    const config: Record<string, unknown> = { "llm.provider": "lmstudio", "llm.model": "Bonsai-8B:Q1_0" };
    vi.spyOn(await import("../../config/settings-migration"), "getSetting").mockImplementation(
      ((k: string, _d: unknown, fallback: unknown) => (k === "llm.model" ? "qwen-text" : (config["llm.provider"] ?? fallback))) as never,
    );
    await applyExplicitModelSwitch(
      { model: "qwen-text", providerId: "lmstudio" }, "lmstudio",
      { getEngine: () => engine, workspaceRoot: "/ws", refresh: () => undefined } as never,
    );
    const ctx = getSessionHostGatewayContext();
    expect(ctx?.configuredModelId).toBe("qwen-text");
    expect(ctx?.baseUrl).toBe("http://127.0.0.1:1234/v1");
    expect(ctx?.nCtxDetected).toBeUndefined(); // the probe re-detects the NEW model's window
  });
});