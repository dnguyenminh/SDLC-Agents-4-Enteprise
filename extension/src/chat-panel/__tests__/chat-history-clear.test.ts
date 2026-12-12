// @vitest-environment jsdom
/**
 * SA4E-445 — "clear ALL chat history" of the SDLC Chat panel.
 *
 * Regression contract:
 *  - the conversation lives in FOUR places (webview / persisted state / engine
 *    / session evidence) — clearing one of them leaves the history visible or
 *    resurrects it on the next turn;
 *  - the persisted tab ids are read BEFORE the wipe (they name the evidence);
 *  - the webview drops its own copy (it re-saves on every change, so a
 *    file-only wipe would put the whole transcript back on disk);
 *  - the engine's per-tab history AND the pipeline states' message lists go
 *    (the legacy turn path copies the latter back into the former).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { clearAllChatHistory } from "../chat-history-clear";
import { PiStateStore } from "../../pi-workflow/pi-workflow-state-store";

const CHAT_DIR = path.resolve(__dirname, "../../../webview-assets/chat");

/** The webview modules the clear handler needs (real files, real load order). */
const MODULES = [
  "chat-core.js",
  "chat-tabroute.js",
  "chat-tabs.js",
  "chat-tabs-ui.js",
  "chat-context-usage.js",
  "chat-messages.js",
  "chat-render.js",
  "chat-tabsync.js",
  "chat-history-clear.js",
];

const ELEMENT_IDS = [
  "chat-messages", "chat-input", "send-btn", "status-indicator", "welcome-state",
  "working-bar", "working-text", "cancel-btn", "follow-btn", "approve-btn",
  "reject-btn", "stop-btn", "ctx-btn", "attach-btn", "model-btn", "model-label",
  "model-dropdown", "context-menu", "autopilot-toggle", "input-context-chips",
  "tab-bar", "tab-add-btn", "context-usage-icon", "context-tooltip",
  "context-full-warning", "full-new-tab", "context-toast", "toast-text",
  "toast-dismiss", "input-attachments", "steering-section", "steering-header",
  "steering-list", "steering-count", "slash-popup", "slash-agents-list",
  "slash-agents-msg-list", "slash-skills-list", "slash-skills-msg-list",
];

function installDom(): void {
  document.body.innerHTML = "";
  for (const id of ELEMENT_IDS) {
    const el = document.createElement("div");
    el.id = id;
    document.body.appendChild(el);
  }
  const tabBar = document.getElementById("tab-bar") as HTMLElement;
  const tabAddBtn = document.getElementById("tab-add-btn") as HTMLElement;
  tabBar.appendChild(tabAddBtn);
  // The context gauge is an SVG arc — `updateContextIcon` writes on it.
  const icon = document.getElementById("context-usage-icon") as HTMLElement;
  icon.innerHTML = '<svg viewBox="0 0 20 20"><circle class="arc-bg" cx="10" cy="10" r="8"></circle>'
    + '<circle class="arc-progress safe" cx="10" cy="10" r="8" stroke-dasharray="50.27" stroke-dashoffset="50.27"></circle></svg>';
}

function loadChatModules(posted: unknown[]): any {
  const win = window as any;
  win.acquireVsCodeApi = () => ({
    postMessage: (msg: unknown) => { posted.push(msg); },
    getState: () => undefined,
    setState: () => undefined,
  });
  if (!win.crypto.randomUUID) {
    let n = 0;
    win.crypto.randomUUID = () => `uuid-${++n}`;
  }
  for (const file of MODULES) {
    win.eval(fs.readFileSync(path.join(CHAT_DIR, file), "utf8"));
  }
  return win.ChatState;
}

describe("SA4E-445 — clear ALL chat history (host flow)", () => {
  it("wipes the engine, the persisted state and the webview — in that order", async () => {
    const order: string[] = [];
    const engine = {
      clearAllChatHistory: vi.fn(async (extra: string[]) => {
        order.push("engine");
        expect(extra).toEqual(["tab-a", "tab-b"]);
        return ["tab-a", "tab-b"];
      }),
    };
    const result = await clearAllChatHistory({
      getEngine: () => engine as never,
      getPersistedTabIds: async () => { order.push("read"); return ["tab-a", "tab-b"]; },
      wipePersistedState: () => { order.push("wipe"); },
      notifyWebview: () => { order.push("notify"); },
    });
    expect(order).toEqual(["read", "engine", "wipe", "notify"]);
    expect(result.tabsCleared).toBe(2);
  });
});

describe("SA4E-445 — the engine store forgets every transcript", () => {
  it("clears the per-tab history AND the pipeline message lists", () => {
    const store = new PiStateStore();
    store.setHistory([{ role: "user", content: "hi" }], "tab-a");
    store.setHistory([{ role: "user", content: "yo" }], "tab-b");
    const state = store.chatStateFor("tab-a");
    state.chatHistory = [{ role: "user", content: "old" }];

    const cleared = store.clearAllChatHistory();

    expect(cleared.sort()).toEqual(["tab-a", "tab-b"]);
    expect(store.getHistory("tab-a")).toEqual([]);
    expect(store.getHistory("tab-b")).toEqual([]);
    expect(state.chatHistory).toEqual([]);
    // The ACTIVE tab must not change (the panel keeps its current tab).
    expect(store.activeTab).toBe("tab-b");
  });
});

describe("SA4E-445 — the webview drops its own copy", () => {
  let posted: unknown[];
  let S: any;

  beforeEach(() => {
    posted = [];
    installDom();
    S = loadChatModules(posted);
  });

  it("keeps ONE fresh empty tab and persists the empty state", async () => {
    const tabId = S.activeTabId;
    S.tabs[0].messages = [{ role: "user", content: "old transcript" }];
    S.messageHistory = [{ text: "old transcript" }];

    S.clearAllHistory();

    expect(S.tabs).toHaveLength(1);
    expect(S.tabs[0].messages).toEqual([]);
    expect(S.tabs[0].id).not.toBe(tabId);
    expect(S.messageHistory).toEqual([]);
    // The rendered transcript is gone (the welcome state is back).
    expect((document.getElementById("chat-messages") as HTMLElement).children).toHaveLength(0);

    await new Promise((resolve) => setTimeout(resolve, 700));
    const save = posted.find((m: any) => m?.type === "chat:saveState") as any;
    expect(save).toBeTruthy();
    expect(save.payload.tabs).toHaveLength(1);
    expect(save.payload.tabs[0].messages).toEqual([]);
    expect(save.payload.messageHistory).toEqual([]);
  });

  // SA4E-445 PHẦN 17: the per-tab RUNTIME maps of the dead tabs must not
  // survive the wipe (a stale "working" flag of a dead tab id).
  it("drops the runtime maps of the wiped tabs", () => {
    S.tabRunning = { "dead-tab": true };
    S.tabLabel = { "dead-tab": "Working..." };

    S.clearAllHistory();

    expect(Object.keys(S.tabRunning)).toHaveLength(0);
    expect(Object.keys(S.tabLabel)).toHaveLength(0);
  });
});
