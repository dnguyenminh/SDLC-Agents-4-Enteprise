/**
 * ChatPanelProvider Compaction tests (split from chat-panel-provider.compaction.test.ts).
 * SA4E-339 — trigger thresholds, webview broadcast, error resilience.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";
import { normalizeUsageToFraction, SessionMonitor } from "../../pi-agent/session-compactor";
import { ContextUsageTracker } from "../context-usage-tracker";
import { createCompactionHarness } from "./compaction-helpers";

// Mock session-compactor to simulate compaction outcomes but keep
// normalizeUsageToFraction intact
vi.mock("../../pi-agent/session-compactor", async (importOriginal) => {
  const actual = await importOriginal() as any;
  return {
    ...actual,
    SessionCompactor: class {
      compact: any;
      constructor() {
        this.compact = vi.fn().mockImplementation((session: any) => {
          if (session.messages.length === 0) { return { action: "none", tokensSaved: 0, session }; }
          return { action: "compact", tokensSaved: 5000, session: { ...session, messages: [
            { role: "user", content: "[compaction] Simulated summary" },
            ...session.messages.slice(-2),
          ] } };
        });
      }
    },
  };
});

describe("ChatPanelProvider Compaction (SA4E-339)", () => {
  let provider: any;
  let mockEngine: any;
  let webviewMessages: any[] = [];

  beforeEach(() => {
    const harness = createCompactionHarness();
    provider = harness.provider; mockEngine = harness.mockEngine;
    webviewMessages = harness.webviewMessages;
  });

  /** Mock history + usage payload (percentage). */
  function mockState(history: any[], pct: number) {
    mockEngine.getChatHistory.mockReturnValue(history);
    provider.contextUsageTracker.getUsagePayload.mockReturnValue({
      total: { tokens: pct * 1280, percentage: pct },
      maxTokens: 128000,
      conversation: { tokens: pct * 1280, percentage: pct },
      mcpTools: { tokens: 0, percentage: 0 },
      steering: { tokens: 0, percentage: 0 },
    });
  }

  it("STC-339-01: Safe Usage (< 80%) No Compaction", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }], 10);
    await provider.updateContextUsageAfterTurn();
    expect(mockEngine.setChatHistory).not.toHaveBeenCalled();
    expect(provider.sessionCompactor.compact).not.toHaveBeenCalled();
  });

  it("STC-339-02: High Usage (>= 95%) Triggers Compaction", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }], 98);
    await provider.updateContextUsageAfterTurn();
    expect(provider.sessionCompactor.compact).toHaveBeenCalled();
    expect(mockEngine.setChatHistory).toHaveBeenCalled();
  });

  it("STC-339-03: Webview Context Meter Broadcast", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }], 98);
    await provider.updateContextUsageAfterTurn();
    const updateMsg = webviewMessages.find(m => m.type === "tab:contextUpdate");
    expect(updateMsg).toBeDefined();
    expect(updateMsg.payload.tokenCount).toBeDefined();
    expect(updateMsg.payload.breakdown).toBeDefined();
    expect(updateMsg.payload.breakdown.conversation).toBe(98);
  });

  it("STC-339-04: Error Resilience", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }], 98);
    mockEngine.setChatHistory.mockImplementation(() => { throw new Error("Mock Error"); });
    await expect(provider.updateContextUsageAfterTurn()).resolves.not.toThrow();
  });

  it("STC-339-05: Boundary 94.5% usage rounds to 0.95 and triggers compaction", async () => {
    const realTracker = new ContextUsageTracker(128000);
    realTracker.updateFromMessages("boundary-tab", [{ content: "x".repeat(120960 * 4) }]);
    const realPayload = realTracker.getUsagePayload("boundary-tab");
    expect(realPayload.total.tokens).toBe(120960);
    expect(realPayload.total.percentage).toBe(95);
    const fraction = normalizeUsageToFraction(realPayload.total.percentage);
    expect(fraction).toBe(0.95);
    expect(SessionMonitor.shouldCompact(fraction)).toBe("compact");
    mockEngine.getChatHistory.mockReturnValue([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }]);
    provider.contextUsageTracker.getUsagePayload.mockReturnValue(realPayload);
    await provider.updateContextUsageAfterTurn();
    expect(provider.sessionCompactor.compact).toHaveBeenCalled();
  });
});