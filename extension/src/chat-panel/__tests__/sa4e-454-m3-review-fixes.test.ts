/**
 * SA4E-454 m3 review P1 — Bug #5 đứt dây vào ContextUsageTracker.
 *
 * A LIVE `tab:contextUpdate` (no `breakdown` — the shape contextUsageSink /
 * wirePeerContext emit on every message_end) must feed the tracker inside
 * ChatPanelProvider.sendToWebview, BEFORE the webview. Otherwise tab:switch
 * or the after-turn recount overwrites the REAL usage (31,714) with the
 * chars/4 estimate (1,875). The test pushes the message through the REAL
 * sendToWebview — it never calls tracker.updateFromLiveUsage by hand.
 */
import { vi, describe, it, expect } from "vitest";
import { ChatPanelProvider } from "../chat-panel-provider";
import { ContextUsageTracker } from "../context-usage-tracker";
import { CountedFlags } from "../chat-panel-provider/counted-flags";
import { updateContextUsageAfterTurn } from "../chat-panel-provider/context-compaction";
import { recordLiveContextUpdate } from "../chat-panel-provider/context-usage";
import type { ContextUsageDeps } from "../chat-panel-provider/context-usage";
import { handleTabAndIoCase } from "../message-handler/handlers-tab-io";
import type { HandlerCtx } from "../message-handler/handlers-common";

// tab:close chạm evidence store + peer registry trên disk — mock để test thuần túy.
vi.mock("../../pi-workflow/session-host/session-evidence-store.js", () => ({ purgeSessionEvidence: vi.fn(async () => {}) }));
vi.mock("../../pi-workflow/peer/lifecycle", () => ({ handlePeerTabClosed: vi.fn(), registerPeerTabIdentity: vi.fn(), renamePeerTabIdentity: vi.fn() }));

/** Exactly what contextUsageSink (adapter) / wirePeerContext (peer) emit live. */
function liveMsg(tabId: string, tokenCount: number, maxTokens: number): any {
  return { type: "tab:contextUpdate", payload: { tabId, tokenCount, maxTokens, percentage: 25, threshold: "safe" } };
}

function providerWithRealTracker(): { provider: ChatPanelProvider; engine: any; tracker: ContextUsageTracker } {
  const provider = new ChatPanelProvider({ fsPath: "/mock/path" } as any, { onStatusChange: vi.fn() } as any, "/mock/ws");
  const engine = {
    getDetectedContextWindow: () => 128000,
    getModelContextWindow: () => 128000,
    getChatHistory: () => [], // tab:switch / worker — webview history EMPTY
    getActiveTabId: () => "tab-1",
  };
  (provider as any).engine = engine;
  const tracker = new ContextUsageTracker(128000);
  (provider as any).contextUsageTracker = tracker;
  return { provider, engine, tracker };
}

describe("SA4E-454 m3 review P1 — live context update nuôi tracker qua sendToWebview", () => {
  it("live msg → tracker; tab:switch với history rỗng vẫn giữ 31,714 (không tụt về 1,875)", async () => {
    const { provider, engine, tracker } = providerWithRealTracker();
    const sent: any[] = [];
    // ĐÚNG đường thật: msg live đi qua sendToWebview của provider
    (provider as any).sendToWebview(liveMsg("tab-1", 31714, 128000));
    expect(tracker.getLiveTokens("tab-1")).toBe(31714);
    const deps: ContextUsageDeps = {
      getOrCreateEngine: () => engine, peekEngine: () => engine, getTabId: () => "tab-1",
      getTracker: () => tracker, getFlags: () => new CountedFlags(), getCompactor: () => ({}) as any,
      sendToWebview: (m) => { sent.push(m); }, getModelId: () => "m",
    };
    await updateContextUsageAfterTurn(deps); // tab:switch / after-turn recount, 0 messages
    const upd = sent.find((m) => m.type === "tab:contextUpdate");
    expect(upd.payload.tokenCount).toBe(31714); // KHÔNG phải 1,875 (chars/4)
    expect(upd.payload.maxTokens).toBe(128000);
  });

  it("payload ước lượng (có breakdown) KHÔNG ghi đè liveTokens", () => {
    const { provider, tracker } = providerWithRealTracker();
    (provider as any).sendToWebview(liveMsg("tab-1", 31714, 128000));
    const est = { type: "tab:contextUpdate", payload: { tabId: "tab-1", tokenCount: 999, maxTokens: 128000, breakdown: { conversation: 1, mcpTools: 0, steering: 0 } } };
    (provider as any).sendToWebview(est as any);
    expect(tracker.getLiveTokens("tab-1")).toBe(31714);
  });

  it("msg không phải tab:contextUpdate hoặc tokenCount=0 bị bỏ qua", () => {
    const { provider, tracker } = providerWithRealTracker();
    (provider as any).sendToWebview({ type: "chat:workingStatus", working: true } as any);
    (provider as any).sendToWebview(liveMsg("tab-1", 0, 128000));
    expect(tracker.getLiveTokens("tab-1")).toBeUndefined();
  });
});

/** HandlerCtx tối thiểu cho các case tab/IO (clearHistory / tab:close). */
function handlerCtx(engine: any, sent: any[], tracker: ContextUsageTracker, flags: CountedFlags): HandlerCtx {
  return {
    getEngine: () => engine,
    sendToWebview: (m) => { sent.push(m); },
    workspaceRoot: "/mock/ws",
    getCurrentModel: () => "m",
    getCurrentMode: () => "autopilot",
    setCurrentModel: () => {},
    setCurrentMode: () => {},
    getTracker: () => tracker,
    getFlags: () => flags,
  } as any;
}

describe("SA4E-454 m3 review P1 — tab trống / Clear Chat hiển thị 0 (không 1,875)", () => {
  it("(a) tab trống (0 messages, chưa có liveTokens) → KHÔNG gửi tab:contextUpdate (dot 8.1: không ghi đè 0 lên tokenCount đã persist), không count steering", async () => {
    const tracker = new ContextUsageTracker(128000);
    const flags = new CountedFlags();
    const sent: any[] = [];
    const engine = { getModelContextWindow: () => 128000, getChatHistory: () => [], getActiveTabId: () => "tab-1" };
    const deps: ContextUsageDeps = {
      getOrCreateEngine: () => engine as any, peekEngine: () => engine as any, getTabId: () => "tab-1",
      getTracker: () => tracker, getFlags: () => flags, getCompactor: () => ({}) as any,
      sendToWebview: (m) => { sent.push(m); }, getModelId: () => "m",
    };
    await updateContextUsageAfterTurn(deps);
    // SA4E-454 dot 8.1 Muc 2: a stale zero recount (worker tab right after a
    // webview reload) must NOT wipe tab.tokenCount from chat-state.json — the
    // gauge keeps its persisted value until a real turn or Clear Chat.
    const upd = sent.find((m) => m.type === "tab:contextUpdate");
    expect(upd).toBeUndefined();
    expect(flags.isSteeringCounted("tab-1")).toBe(false);
  });

  it("(b) live 31,714 rồi chat:clearHistory → reset sạch về 0 + phát tab:contextUpdate tokenCount: 0", async () => {
    const tracker = new ContextUsageTracker(128000);
    const flags = new CountedFlags();
    const sent: any[] = [];
    recordLiveContextUpdate(tracker, liveMsg("tab-1", 31714, 128000)); // đường thật, không gọi tay
    flags.markSteeringCounted("tab-1");
    expect(tracker.getLiveTokens("tab-1")).toBe(31714);
    const engine = { getActiveTabId: () => "tab-1", clearChat: vi.fn(async () => {}) };
    await handleTabAndIoCase({ type: "chat:clearHistory", tabId: "tab-1" } as any, handlerCtx(engine, sent, tracker, flags));
    expect(engine.clearChat).toHaveBeenCalledWith("tab-1");
    expect(tracker.getLiveTokens("tab-1")).toBeUndefined();
    expect(flags.isSteeringCounted("tab-1")).toBe(false);
    const upd = sent.find((m) => m.type === "tab:contextUpdate");
    expect(upd.payload.tabId).toBe("tab-1");
    expect(upd.payload.tokenCount).toBe(0);
  });

  it("(c) tab:close → xóa tracker + flags của tab đóng (không rò bộ nhớ)", async () => {
    const tracker = new ContextUsageTracker(128000);
    const flags = new CountedFlags();
    const sent: any[] = [];
    recordLiveContextUpdate(tracker, liveMsg("tab-9", 5000, 128000));
    flags.markSteeringCounted("tab-9");
    const engine = { getActiveTabId: () => "tab-1", cancel: vi.fn() };
    await handleTabAndIoCase({ type: "tab:close", payload: { tabId: "tab-9" } } as any, handlerCtx(engine, sent, tracker, flags));
    expect(tracker.getLiveTokens("tab-9")).toBeUndefined();
    expect(flags.isSteeringCounted("tab-9")).toBe(false);
  });
});
