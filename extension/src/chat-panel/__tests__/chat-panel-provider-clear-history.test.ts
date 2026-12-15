/**
 * SA4E-445 — ChatPanelProvider.clearAllChatHistory wiring.
 *
 * Regression contract (host flow, chat-history-clear.ts):
 *  1. the PERSISTED tab ids are read BEFORE the wipe (they name the evidence);
 *  2. the ENGINE clears per-tab histories + session evidence;
 *  3. the PERSISTED state file is wiped (clearPersistedState → StateManager.clear);
 *  4. the WEBVIEW is notified LAST (it owns the final empty write).
 */
import { describe, it, expect, vi } from "vitest";
import { ChatPanelProvider } from "../chat-panel-provider";

/** Build a provider with the engine + state manager + webview sink stubbed. */
function createClearHistoryHarness(loadChatState: () => Promise<unknown>) {
  const order: string[] = [];
  const sent: unknown[] = [];
  const provider = new ChatPanelProvider({ fsPath: "/mock/path" } as never, { onStatusChange: vi.fn() } as never, "/mock/ws");
  const engine = {
    clearAllChatHistory: vi.fn(async (extra: readonly string[]) => {
      order.push("engine");
      return [...extra];
    }),
  };
  const stub = provider as unknown as {
    getEngine: () => unknown;
    stateManager: { loadChatState: () => Promise<unknown>; clearPersistedState: () => Promise<void> };
    sendToWebview: (msg: unknown) => void;
  };
  stub.getEngine = () => engine;
  stub.stateManager.loadChatState = async () => { order.push("read"); return loadChatState(); };
  stub.stateManager.clearPersistedState = async () => { order.push("wipe"); };
  stub.sendToWebview = (msg) => { order.push("notify"); sent.push(msg); };
  return { provider, engine, order, sent };
}

/** Persisted state with two user tabs (id + name), as the webview saves it. */
function twoTabState() {
  return {
    state: { tabs: [{ id: "tab-a", name: "A" }, { id: "tab-b", name: "B" }], activeTabId: "tab-a" },
    savedAt: undefined,
  };
}

describe("SA4E-445 — ChatPanelProvider.clearAllChatHistory", () => {
  it("reads persisted ids → engine → wipe → notify, in that order", async () => {
    const { provider, engine, order, sent } = createClearHistoryHarness(async () => twoTabState());

    const result = await provider.clearAllChatHistory();

    // SA4E-454 m3 review P1: sau notify còn các tab:contextUpdate (gauge về 0)
    // cho từng tab bị xóa — hợp đồng cốt lõi (read→engine→wipe→notify) giữ nguyên.
    expect(order.slice(0, 4)).toEqual(["read", "engine", "wipe", "notify"]);
    expect(engine.clearAllChatHistory).toHaveBeenCalledWith(["tab-a", "tab-b"]);
    expect(result).toEqual({ tabsCleared: 2 });
    expect(sent[0]).toEqual({ type: "chat:clearAllHistory" });
    const gauges = (sent.slice(1) as any[]).map((m) => [m.type, m.payload?.tabId, m.payload?.tokenCount]);
    expect(gauges).toEqual([["tab:contextUpdate", "tab-a", 0], ["tab:contextUpdate", "tab-b", 0]]);
  });

  it("exposes the method the sdlcAgents.clearChatHistory command calls", () => {
    const { provider } = createClearHistoryHarness(async () => twoTabState());
    expect(typeof provider.clearAllChatHistory).toBe("function");
  });

  it("survives empty persisted state (0 tabs cleared, still wipes + notifies)", async () => {
    const { provider, engine, order } = createClearHistoryHarness(
      async () => ({ state: { tabs: [], activeTabId: "" }, savedAt: undefined }),
    );

    const cleared = await provider.clearAllChatHistory();

    expect(order).toEqual(["read", "engine", "wipe", "notify"]);
    expect(engine.clearAllChatHistory).toHaveBeenCalledWith([]);
    expect(cleared).toEqual({ tabsCleared: 0 });
  });
});