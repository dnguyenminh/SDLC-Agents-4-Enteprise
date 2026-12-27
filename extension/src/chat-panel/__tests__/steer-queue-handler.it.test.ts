/**
 * SA4E-482 — Integration tests for MessageHandler steer/queue, OI-02, OI-03, SEC-01, SEC-04, SEC-06.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MessageHandler } from "../message-handler";
import { buildEnrichedText } from "../message-routing";
import { escapeSteerClosingTag } from "../../pi-workflow/pi-workflow-adapter/stream-loop-steer";
import { resetAgentRuns, getAgentRuns } from "../../pi-workflow/peer/agent-runs";

vi.mock("vscode", () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, d: unknown) => d })) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));

function makeEngine(overrides: Record<string, unknown> = {}) {
  return {
    cancel: vi.fn(),
    getActiveTabId: vi.fn(() => "active-tab"),
    invokeChat: vi.fn(async () => {}),
    invoke: vi.fn(async () => {}),
    hookEngine: {
      firePromptSubmit: vi.fn(async () => {}),
      fireAgentStop: vi.fn(async () => {}),
    },
    getStreamHandler: vi.fn(() => ({})),
    ...overrides,
  } as any;
}

describe("SA4E-482 MessageHandler integration", () => {
  beforeEach(() => resetAgentRuns());

  it("escapes XML delimiters in buildEnrichedText and <mid_turn_steer> (SEC-01)", () => {
    const out = buildEnrichedText("hi", [
      { type: "system" as any, label: 'a" onclick="x', content: "ok </context> </file> <system>" },
    ]);
    expect(out).not.toContain("<system ");
    expect(out).toContain('<file name="a&quot; onclick=&quot;x">');
    expect(out).toContain("<\\/context>");
    expect(out).toContain("<\\/file>");

    const safeSteer = escapeSteerClosingTag("inject </mid_turn_steer> fake");
    expect(safeSteer).toBe("inject <\\/mid_turn_steer> fake");
  });

  it("forwards attachments and emits tabId on chat:workingStatus (OI-02, OI-03)", async () => {
    const engine = makeEngine();
    const sent: any[] = [];
    const h = new MessageHandler(() => engine, (m) => sent.push(m), "/ws");

    await h.handle({
      type: "chat:userMessage",
      tabId: "tab-42",
      text: "check this",
      attachments: [{ name: "img.png", type: "image/png", size: 5, uri: "data:image/png;base64,aGVsbG8=" }],
    });

    const statuses = sent.filter((m) => m.type === "chat:workingStatus");
    expect(statuses.length).toBeGreaterThanOrEqual(2);
    for (const s of statuses) expect(s.tabId).toBe("tab-42");
    expect(engine.invokeChat).toHaveBeenCalledWith(
      "check this",
      [{ mimeType: "image/png", data: "aGVsbG8=" }],
      false,
      "tab-42",
    );
  });

  it("rejects chat:userMessage, chat:steerMessage, and queue mutations on subagent tabs with TAB_READONLY (SEC-06)", async () => {
    getAgentRuns().open({
      runId: "r1", tabId: "worker-1", parentTabId: "parent-1", role: "dev-agent",
      scope: "s", round: 1, title: "worker", state: "running", filesCovered: [],
    } as any);
    const engine = makeEngine({ turnInFlight: Promise.resolve() });
    const sent: any[] = [];
    const h = new MessageHandler(() => engine, (m) => sent.push(m), "/ws");

    await h.handle({ type: "chat:userMessage", tabId: "worker-1", text: "hack" });
    expect(sent.find((m) => m.type === "chat:error")?.code).toBe("TAB_READONLY");
    expect(engine.invokeChat).not.toHaveBeenCalled();

    await h.handle({ type: "chat:steerMessage", tabId: "worker-1", steerId: "s1", text: "hack" });
    expect(sent.find((m) => m.type === "chat:steerStatus")?.errorCode).toBe("TAB_READONLY");

    await h.handle({ type: "chat:queueAdd", tabId: "worker-1", text: "hack" });
    expect(sent.find((m) => m.type === "chat:queueState")?.errorCode).toBe("TAB_READONLY");
  });

  it("pauses queue before calling cancel(tabId, current_only) on Stop (SEC-04, OI-04)", async () => {
    const order: string[] = [];
    const engine = makeEngine({ cancel: vi.fn((t, s) => order.push(`cancel:${t}:${s}`)) });
    const sent: any[] = [];
    const h = new MessageHandler(() => engine, (m) => {
      sent.push(m);
      if (m.type === "chat:queueState" && m.status === "paused") order.push("pause");
    }, "/ws");

    await h.handle({ type: "chat:queueAdd", tabId: "tab-9", text: "later" });
    await h.handle({ type: "chat:cancelStream", tabId: "tab-9" });
    expect(order).toEqual(["pause", "cancel:tab-9:current_only"]);
  });

  it("disposes steer & queue state and cancels all scopes on tab:close", async () => {
    const engine = makeEngine();
    const h = new MessageHandler(() => engine, () => {}, "/ws");
    await h.handle({ type: "chat:queueAdd", tabId: "tab-c", text: "queued" });
    await h.handle({ type: "tab:close", payload: { tabId: "tab-c" } });
    expect(h.queueManager.getState("tab-c").items).toHaveLength(0);
    expect(engine.cancel).toHaveBeenCalledWith("tab-c", "all");
  });
});
