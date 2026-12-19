// @vitest-environment jsdom
/**
 * SA4E-454 UI fix — subagent Context-Details breakdown.
 *
 * A subagent tab's first `peer:context` carries mcpTools=0/steering=0, so the
 * whole live total used to land in `conversation` and the popup showed
 * "MCP tools: 0%". The tracker now seeds the session baselines (root tab's real
 * tool/steering load), the live payload is enriched with the real breakdown, and
 * the webview prints "3.5K (3%)" — never a misleading bare "0%".
 */
import { describe, it, expect } from "vitest";
import { ContextUsageTracker } from "../context-usage-tracker";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

describe("SA4E-454 UI fix — tracker seeds the subagent breakdown", () => {
  it("subagent inherits the root MCP/Steering baseline, conversation = remainder", () => {
    const t = new ContextUsageTracker(128000);
    t.addToolTokens("root", "x".repeat(14096));        // mcpTools = 3524 (baseline)
    t.updateSteeringTokens("root", ["y".repeat(7500)]); // steering = 1875 (baseline)
    t.updateFromLiveUsage("w1", 14460, 128000);        // subagent's first peer:context
    const p = t.getUsagePayload("w1");
    expect(p.total.tokens).toBe(14460);
    expect(p.mcpTools.tokens).toBe(3524);
    expect(p.steering.tokens).toBe(1875);
    expect(p.conversation.tokens).toBe(9061); // 14460 - 3524 - 1875
    expect(p.mcpTools.percentage).toBe(3);
    expect(p.steering.percentage).toBe(1);
    expect(p.conversation.percentage).toBe(7);
  });

  it("caps the seeded breakdown so conversation never goes negative", () => {
    const t = new ContextUsageTracker(128000);
    t.addToolTokens("root", "x".repeat(40000));           // baseline mcpTools = 10000
    t.updateSteeringTokens("root", ["y".repeat(40000)]);  // baseline steering = 10000
    t.updateFromLiveUsage("w1", 5000, 128000);            // live total < baseline sum
    const p = t.getUsagePayload("w1");
    expect(p.conversation.tokens).toBe(0);
    expect(p.mcpTools.tokens + p.steering.tokens).toBeLessThanOrEqual(5000);
  });

  it("empty tab and cleared tab still report 0 (Clear Chat untouched)", () => {
    const t = new ContextUsageTracker(128000);
    t.addToolTokens("root", "x".repeat(14096));
    const fresh = t.getUsagePayload("never-seen");
    expect(fresh.total.tokens).toBe(0);
    expect(fresh.mcpTools.tokens).toBe(0);
    t.clearTab("root");
    const cleared = t.getUsagePayload("root");
    expect(cleared.total.tokens).toBe(0);
    expect(cleared.mcpTools.tokens).toBe(0);
    expect(cleared.steering.tokens).toBe(0);
  });
});

describe("SA4E-454 UI fix — webview Context Details formatting", () => {
  it("fmtPart prints tokens + %, and <1% (with tokens) when pct rounds to 0", () => {
    installChatDom();
    const S = loadChatModules();
    expect(S.fmtPart(3, 3524)).toBe("3.5K (3%)");
    expect(S.fmtPart(1, 1875)).toBe("1.9K (1%)");
    expect(S.fmtPart(0, 500)).toBe("500 (<1%)"); // 500/128000 → pct 0, but real tokens
    expect(S.fmtPart(0, 0)).toBe("0%");
  });

  it("Context Details popup shows 3.5K (3%) / 1.9K (1%) — never MCP tools: 0%", () => {
    installChatDom();
    const S = loadChatModules();
    S.handleContextUpdate({
      tabId: S.activeTabId, tokenCount: 14460, maxTokens: 128000, percentage: 11, threshold: "safe",
      breakdown: { conversation: 7, mcpTools: 3, steering: 1 },
      breakdownTokens: { conversation: 9061, mcpTools: 3524, steering: 1875 },
    });
    const shown: string[] = [];
    S.showToast = (html: string) => { shown.push(html); };
    (document.getElementById("context-usage-icon") as HTMLElement).click();
    const html = shown.join("");
    expect(html).toContain("3.5K (3%)");
    expect(html).toContain("1.9K (1%)");
    expect(html).not.toContain("MCP tools: 0%");
    expect(html).not.toContain("Steering: 0%");
  });
});
