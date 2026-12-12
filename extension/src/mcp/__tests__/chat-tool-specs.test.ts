// Unit tests for the hidden ide_current_chat* MCP tools: registration,
// listing/filtering, paging, truncation, role filter, search, malformed
// records, and the "chat panel not initialized" error path.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { executeLocalTool, getLocalToolDefinitions, isLocalTool } from "../../backend-local-tools";
import { registerIdeControlTools } from "../ide-control-tools";
import { registerChatStateSource, clearChatStateSource } from "../../chat-panel/chat-state-source";
import type { ChatStateSnapshot } from "../../chat-panel/models/chat-state-snapshot";

const SAVED_AT = "2026-11-23T21:48:11.000Z";

function fixture(): ChatStateSnapshot {
  const sm = {
    id: "sm-1", name: "/sm-agent phối hợp team", tokenCount: 1200, maxTokens: 16384, engineRunId: "run-1",
    messages: [
      { role: "user", content: "review project", timestamp: "2026-11-23T10:00:00.000Z" },
      { role: "thinking", text: "plan the review", durationMs: 120 },
      { role: "tool", toolData: { name: "read_file", args: { path: "a.ts" }, status: "completed", result: "x".repeat(5000), duration: 15, timestamp: 1795449600000 } },
      { role: "agent-link", agentTabId: "dev-1", direction: "child", label: "⚡ dev-agent →" },
      { role: "assistant", content: "Found BUG in parser", timestamp: "2026-11-23T10:05:00.000Z" },
      "not-a-message",
    ],
  };
  const dev = { id: "dev-1", name: "dev-agent", parentTabId: "sm-1", archived: true, messages: [{ role: "assistant", content: "fixed the bug" }] };
  return { state: { tabs: [sm, dev, { broken: true }] as never, activeTabId: "dev-1" }, savedAt: SAVED_AT };
}

/** Execute a local tool and decode its JSON text payload. */
async function call(name: string, args: Record<string, unknown>): Promise<any> {
  const res = (await executeLocalTool(name, args)) as { content: Array<{ text: string }> };
  return JSON.parse(res.content[0].text);
}

describe("ide_current_chat* tools", () => {
  beforeEach(() => {
    registerIdeControlTools();
    registerChatStateSource(async () => fixture());
  });
  afterEach(() => clearChatStateSource());

  it("registers the three tools as hidden", () => {
    const defs = getLocalToolDefinitions();
    for (const name of ["ide_current_chatListTabs", "ide_current_chatGetTab", "ide_current_chatSearch"]) {
      expect(isLocalTool(name)).toBe(true);
      expect(defs.find((d) => d.name === name)?.hidden).toBe(true);
    }
  });

  it("lists valid tabs with summaries and savedAt, dropping malformed tabs", async () => {
    const out = await call("ide_current_chatListTabs", {});
    expect(out.savedAt).toBe(SAVED_AT);
    expect(out.total).toBe(2);
    const sm = out.tabs[0];
    expect(sm).toMatchObject({ id: "sm-1", messageCount: 6, engineRunId: "run-1", active: false, archived: false });
    expect(sm.roleCounts).toMatchObject({ user: 1, tool: 1, assistant: 1, unknown: 1 });
    expect(sm.firstTimestamp).toBe("2026-11-23T10:00:00.000Z");
    expect(out.tabs[1]).toMatchObject({ id: "dev-1", active: true, archived: true, parentTabId: "sm-1" });
  });

  it("filters by name, parent and archived", async () => {
    expect((await call("ide_current_chatListTabs", { nameContains: "DEV" })).total).toBe(1);
    expect((await call("ide_current_chatListTabs", { parentTabId: "sm-1" })).tabs[0].id).toBe("dev-1");
    expect((await call("ide_current_chatListTabs", { includeArchived: false })).total).toBe(1);
  });

  it("pages messages with original indices and nextOffset", async () => {
    const p1 = await call("ide_current_chatGetTab", { tabId: "sm-1", limit: 4 });
    expect(p1.messages.map((m: any) => m.index)).toEqual([0, 1, 2, 3]);
    expect(p1.nextOffset).toBe(4);
    const p2 = await call("ide_current_chatGetTab", { tabId: "sm-1", offset: 4, limit: 4 });
    expect(p2.nextOffset).toBeNull();
    expect(p2.messages[1]).toMatchObject({ index: 5, role: "unknown", invalid: true });
  });

  it("flattens tool calls, truncates at maxChars and keeps link targets", async () => {
    const out = await call("ide_current_chatGetTab", { tabId: "sm-1", maxChars: 100 });
    const tool = out.messages[2];
    expect(tool.text.startsWith('read_file({"path":"a.ts"}) [completed] → x')).toBe(true);
    expect(tool).toMatchObject({ truncated: true, tool: { name: "read_file", status: "completed", durationMs: 15 } });
    expect(tool.text.length).toBe(100);
    expect(tool.timestamp).toBe(new Date(1795449600000).toISOString());
    expect(out.messages[3]).toMatchObject({ linkTabId: "dev-1", text: "⚡ dev-agent →" });
  });

  it("filters a page by role", async () => {
    const out = await call("ide_current_chatGetTab", { tabId: "sm-1", role: "assistant" });
    expect(out.total).toBe(1);
    expect(out.messages[0]).toMatchObject({ index: 4, text: "Found BUG in parser" });
  });

  it("searches case-insensitively across tabs with snippets and a limit", async () => {
    const out = await call("ide_current_chatSearch", { query: "bug" });
    expect(out.hits.map((h: any) => h.tabId)).toEqual(["sm-1", "dev-1"]);
    expect(out.hits[0]).toMatchObject({ index: 4, role: "assistant" });
    expect(out.hits[0].snippet).toContain("BUG");
    const capped = await call("ide_current_chatSearch", { query: "bug", limit: 1 });
    expect(capped).toMatchObject({ truncated: true });
    expect(capped.hits).toHaveLength(1);
  });

  it("rejects unknown tabs and invalid arguments", async () => {
    await expect(executeLocalTool("ide_current_chatGetTab", { tabId: "nope" })).rejects.toThrow(/not found/);
    await expect(executeLocalTool("ide_current_chatGetTab", {})).rejects.toThrow(/Invalid arguments — tabId/);
    await expect(executeLocalTool("ide_current_chatSearch", { query: "" })).rejects.toThrow(/Invalid arguments/);
  });

  it("fails clearly when the chat panel is not initialized", async () => {
    clearChatStateSource();
    await expect(executeLocalTool("ide_current_chatListTabs", {})).rejects.toThrow(/not initialized/);
  });
});
