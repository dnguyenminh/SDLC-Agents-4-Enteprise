/**
 * ChatPanelProvider Compaction tests (split from chat-panel-provider.compaction.test.ts).
 * SA4E-339 — summary message contract, usage normalization, regression check.
 */
import { vi, describe, it, expect, beforeEach } from "vitest";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import * as path from "node:path";
import { normalizeUsageToFraction } from "../../pi-agent/session-compactor";
import { formatSummaryMessage } from "../../pi-agent/summarizer";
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

  it("STC-339-06: Exactly 2 messages, usage >=95%", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }], 98);
    await provider.updateContextUsageAfterTurn();
    expect(provider.sessionCompactor.compact).not.toHaveBeenCalled();
  });

  it("STC-339-07: Engine is null", async () => {
    provider.engine = null;
    await expect(provider.updateContextUsageAfterTurn()).resolves.not.toThrow();
    expect(provider.contextUsageTracker.getUsagePayload).not.toHaveBeenCalled();
  });

  it("STC-339-08: compact() returns action != compact", async () => {
    provider.sessionCompactor.compact.mockReturnValueOnce({ action: "none", session: { messages: [] }, tokensSaved: 0 });
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }], 98);
    await provider.updateContextUsageAfterTurn();
    expect(mockEngine.setChatHistory).not.toHaveBeenCalled();
  });

  it("STC-339-09: SEC-330-01 Role validation", async () => {
    mockState([{ role: "user", content: "msg1" }, { role: "assistant", content: "msg2" }, { role: "user", content: "msg3" }], 98);
    await provider.updateContextUsageAfterTurn();
    expect(mockEngine.setChatHistory).toHaveBeenCalled();
    const calls = mockEngine.setChatHistory.mock.calls[0][0];
    expect(calls[0].role).toBe("user");
    expect(calls[0].content).toContain("[compaction]");
    const compacted = provider.sessionCompactor.compact.mock.results[0].value.session.messages;
    expect(calls).toEqual(compacted);
    expect(calls.map((m: { role: string }) => m.role)).not.toContain("system");
    expect(calls).toHaveLength(3);
    const summaryMsg = formatSummaryMessage({ intent: "refactor auth flow", toolsUsed: ["read", "edit"], lastResponse: "Done: refactored login." });
    expect(summaryMsg.role).toBe("user");
    expect(summaryMsg.content).toContain("[compaction]");
    expect(summaryMsg.role).not.toBe("system");
  });

  it("STC-339-10: SEC-330-02 Usage normalization", async () => {
    const fraction = normalizeUsageToFraction(150);
    expect(fraction).toBeLessThanOrEqual(1.0);
    expect(fraction).toBeGreaterThanOrEqual(0.0);
  });

  it("STC-339-11: AC-05 Regression — pre-existing chat suite passes with 0 failures", async () => {
    const extensionDir = path.resolve(__dirname, "../../..");
    const requireFromTests = createRequire(path.join(__dirname, "stc311-resolver.cjs"));
    const vitestManifest = requireFromTests.resolve("vitest/package.json");
    const vitestBin = path.join(path.dirname(vitestManifest), "vitest.mjs");
    const env = { ...process.env };
    delete env.VITEST; delete env.VITEST_POOL_ID; delete env.VITEST_WORKER_ID;
    const result = spawnSync(process.execPath, [vitestBin, "run", "src/__tests__/chat"], { cwd: extensionDir, encoding: "utf-8", timeout: 150_000, maxBuffer: 16 * 1024 * 1024, env });
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, "");
    const tail = output.slice(-4000);
    expect(result.error, `status=${result.status} signal=${result.signal} error=${result.error} tail=${tail}`).toBeUndefined();
    expect(result.status, tail).toBe(0);
    const passed = output.match(/Tests\s+([\d,]+)\s+passed/) ?? output.match(/Test Files\s+([\d,]+)\s+passed/);
    expect(passed, tail).not.toBeNull();
    expect(Number(passed![1].replace(/,/g, ""))).toBeGreaterThan(0);
  }, 180_000);
});