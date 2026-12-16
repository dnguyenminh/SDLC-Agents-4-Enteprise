/**
 * SA4E-454 m3 Bug #5 + Bug #6 (extension side) —
 * #5: the tracker's LIVE usage (from the SDK message_end) wins over the
 *     chars/4 estimate and survives an empty webview history (tab switch /
 *     worker tab must never show 0 while the LLM really used 31,714 tokens);
 *     per-tab counted flags (no single global flag).
 * #6: `/compact` is parsed + intercepted (never sent to the LLM), drives the
 *     real session host compact, refreshes the gauge, and always clears the
 *     spinner on success AND failure.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ContextUsageTracker } from "../context-usage-tracker";
import { CountedFlags } from "../chat-panel-provider/counted-flags";
import { updateContextUsageAfterTurn } from "../chat-panel-provider/context-compaction";
import type { ContextUsageDeps } from "../chat-panel-provider/context-usage";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import { parseCompactCommand, tryHandleCompactCommand } from "../message-handler/compact-command";
import { getSessionHost } from "../../pi-workflow/session-host/registry";

vi.mock("../../pi-workflow/session-host/registry", () => ({
  getSessionHost: vi.fn(),
}));

const getSessionHostMock = vi.mocked(getSessionHost);

/** Deps for updateContextUsageAfterTurn with a stub engine + real tracker. */
function depsOf(engine: Partial<PiWorkflowAdapter>, tracker: ContextUsageTracker, sent: any[]): ContextUsageDeps {
  return {
    getOrCreateEngine: () => engine as PiWorkflowAdapter,
    peekEngine: () => engine as PiWorkflowAdapter,
    getTabId: () => "tab-1",
    getTracker: () => tracker,
    getFlags: () => new CountedFlags(),
    getCompactor: () => ({}) as any,
    sendToWebview: (msg) => { sent.push(msg); },
    getModelId: () => "test-model",
  };
}

describe("SA4E-454 m3 Bug #5 — ContextUsageTracker live usage", () => {
  it("updateFromLiveUsage wins over the estimate for total + per-tab maxTokens", () => {
    const t = new ContextUsageTracker(128000);
    t.updateFromMessages("w1", [{ content: "x".repeat(400) }]); // estimate = 100
    t.updateFromLiveUsage("w1", 31714, 128000);
    const p = t.getUsagePayload("w1");
    expect(p.total.tokens).toBe(31714);
    expect(p.maxTokens).toBe(128000);
    expect(p.total.percentage).toBe(25); // 31714/128000 ≈ 25%
    // conversation shows the live remainder after mcp+steering (0 here)
    expect(p.conversation.tokens).toBe(31714);
  });

  it("a per-tab window does not leak into other tabs", () => {
    const t = new ContextUsageTracker(128000);
    t.updateFromLiveUsage("w1", 8000, 16384);
    expect(t.getUsagePayload("w1").maxTokens).toBe(16384);
    expect(t.getUsagePayload("w1").total.percentage).toBe(49);
    expect(t.getUsagePayload("other").maxTokens).toBe(128000);
    expect(t.getLiveTokens("other")).toBeUndefined();
  });

  it("a zero usage report never wipes a good value; clearTab clears live", () => {
    const t = new ContextUsageTracker(128000);
    t.updateFromLiveUsage("w1", 5000);
    t.updateFromLiveUsage("w1", 0);
    expect(t.getLiveTokens("w1")).toBe(5000);
    t.clearTab("w1");
    expect(t.getLiveTokens("w1")).toBeUndefined();
  });

  it("counted flags are per tab (no single global flag)", () => {
    const f = new CountedFlags();
    expect(f.isSteeringCounted("a")).toBe(false);
    f.markSteeringCounted("a");
    expect(f.isSteeringCounted("a")).toBe(true);
    expect(f.isSteeringCounted("b")).toBe(false); // the old global flag bug
    expect(f.isToolDefsCounted("b")).toBe(false);
    f.markToolDefsCounted("b");
    expect(f.isToolDefsCounted("b")).toBe(true);
    expect(f.isToolDefsCounted("a")).toBe(false);
  });
});

describe("SA4E-454 m3 Bug #5 — updateContextUsageAfterTurn keeps live usage on empty history", () => {
  it("tab:switch onto a worker tab with empty webview history does NOT reset to 0", async () => {
    const sent: any[] = [];
    const tracker = new ContextUsageTracker(128000);
    tracker.updateFromLiveUsage("tab-1", 31714, 128000); // realtime report from the SDK
    const engine = {
      getChatHistory: () => [], // worker tab: webview history empty
      getModelContextWindow: () => 128000,
    };
    await updateContextUsageAfterTurn(depsOf(engine, tracker, sent));
    const update = sent.find((m) => m.type === "tab:contextUpdate");
    expect(update).toBeDefined();
    expect(update.payload.tabId).toBe("tab-1");
    expect(update.payload.tokenCount).toBe(31714); // NOT 0
    expect(update.payload.maxTokens).toBe(128000);
  });
});

describe("SA4E-454 m3 Bug #6 — /compact command", () => {
  beforeEach(() => { getSessionHostMock.mockReset(); });

  it("parseCompactCommand matches /compact with optional instructions only", () => {
    expect(parseCompactCommand("/compact")).toBe("");
    expect(parseCompactCommand("/compact keep the plan")).toBe("keep the plan");
    expect(parseCompactCommand("please /compact this")).toBeNull();
    expect(parseCompactCommand("/compacted")).toBeNull();
    expect(parseCompactCommand("hello")).toBeNull();
  });

  /** Run /compact against a mocked live host and return everything sent. */
  async function runCompactSuccess(): Promise<{ sent: any[]; tracker: ContextUsageTracker; compact: ReturnType<typeof vi.fn> }> {
    const sent: any[] = [];
    const tracker = new ContextUsageTracker(128000);
    const compact = vi.fn().mockResolvedValue({ summary: "s", tokensBefore: 50000, tokensAfter: 8000 });
    getSessionHostMock.mockResolvedValue({ compact } as any);
    const engine = { getActiveTabId: () => "tab-9" } as unknown as PiWorkflowAdapter;
    await tryHandleCompactCommand("/compact focus on tests", "tab-9", {
      workspaceRoot: "/ws", getEngine: () => engine, sendToWebview: (m) => { sent.push(m); },
      getTracker: () => tracker, getMaxTokens: () => 128000,
    });
    return { sent, tracker, compact };
  }

  it("intercepts /compact: real host compact called with the instructions", async () => {
    const { sent, compact } = await runCompactSuccess();
    expect(getSessionHostMock).toHaveBeenCalledWith("/ws", "tab-9");
    expect(compact).toHaveBeenCalledWith("focus on tests");
    const notice = sent.find((m) => m.type === "chat:streamComplete");
    // SA4E-454 dot 8.5 Muc 2: the notice now carries the `Compaction · in/out`
    // header (compact 50K-token context → 8K) — the old assertion pinned the
    // `toLocaleString` savings line, superseded by the in/out header format.
    expect(notice.finalContent).toContain("Compaction · 50K in · 8K out");
  });

  it("intercepts /compact: gauge update + spinner on→off (success)", async () => {
    const { sent, tracker } = await runCompactSuccess();
    const statuses = sent.filter((m) => m.type === "chat:workingStatus");
    expect(statuses[0]).toMatchObject({ working: true, tabId: "tab-9" });
    expect(statuses[statuses.length - 1]).toMatchObject({ working: false, tabId: "tab-9" });
    const update = sent.find((m) => m.type === "tab:contextUpdate");
    expect(update.payload.tokenCount).toBe(8000); // gauge tụt realtime
    expect(tracker.getLiveTokens("tab-9")).toBe(8000);
  });

  it("a failing compact still reports + clears the spinner (never crashes)", async () => {
    const sent: any[] = [];
    const compact = vi.fn().mockRejectedValue(new Error("boom"));
    getSessionHostMock.mockResolvedValue({ compact } as any);
    const engine = { getActiveTabId: () => "tab-9" } as unknown as PiWorkflowAdapter;

    const handled = await tryHandleCompactCommand("/compact", undefined, {
      workspaceRoot: "/ws", getEngine: () => engine, sendToWebview: (m) => { sent.push(m); },
    });

    expect(handled).toBe(true);
    const notice = sent.find((m) => m.type === "chat:streamComplete");
    expect(notice.finalContent).toContain("không thực hiện được");
    expect(notice.finalContent).toContain("boom");
    const statuses = sent.filter((m) => m.type === "chat:workingStatus");
    expect(statuses[statuses.length - 1]).toMatchObject({ working: false });
  });

  it("falls back to SessionCompactor on engine history when no live host; too-short history is reported", async () => {
    const sent: any[] = [];
    getSessionHostMock.mockResolvedValue(undefined);
    const engine = {
      getActiveTabId: () => "tab-9",
      getChatHistory: () => [{ role: "user", content: "hi" }], // < 2 messages
    } as unknown as PiWorkflowAdapter;

    const handled = await tryHandleCompactCommand("/compact", "tab-9", {
      workspaceRoot: "/ws", getEngine: () => engine, sendToWebview: (m) => { sent.push(m); },
    });

    expect(handled).toBe(true);
    const notice = sent.find((m) => m.type === "chat:streamComplete");
    expect(notice.finalContent).toContain("lịch sử quá ngắn");
  });

  it("a plain message is NOT intercepted (goes to the LLM path)", async () => {
    const engine = { getActiveTabId: () => "tab-9" } as unknown as PiWorkflowAdapter;
    const handled = await tryHandleCompactCommand("review the code", "tab-9", {
      workspaceRoot: "/ws", getEngine: () => engine, sendToWebview: () => undefined,
    });
    expect(handled).toBe(false);
    expect(getSessionHostMock).not.toHaveBeenCalled();
  });
});
