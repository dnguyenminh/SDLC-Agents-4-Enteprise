// @vitest-environment jsdom
/**
 * SA4E-445 — the live "sub-agent activity" block BELOW the spawn tool call.
 *
 * The webview modules are loaded the way ChatHtmlBuilder loads them (plain
 * browser JS, script-tag order), so the DOM assertions are the REAL ones:
 *  - the block is rendered IMMEDIATELY after the spawn tool block (AC-1);
 *  - an update refreshes the SAME element IN PLACE with the new counts (AC-3);
 *  - the entry sits right AFTER the tool entry in the tab model (AC-4);
 *  - an agent without actions shows the explicit empty state (AC-6);
 *  - a payload that arrives BEFORE the tool block is buffered, not lost (AC-3).
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as fs from "fs";
import * as path from "path";

const CHAT_DIR = path.resolve(__dirname, "../../../webview-assets/chat");

/** The modules under test + their real load-order dependencies. */
const MODULES = [
  "chat-core.js", "chat-tabroute.js", "chat-tabs.js", "chat-tabs-ui.js",
  "chat-context-usage.js", "chat-send.js", "chat-messages.js",
  "chat-render.js", "chat-render-tool.js", "chat-stream.js",
  "chat-peer-ui.js", "chat-peer-activity.js", "chat-tabsync.js",
];

/** Element ids the chat modules look up at load time. */
const ELEMENT_IDS = [
  "chat-messages", "chat-input", "send-btn", "status-indicator", "welcome-state",
  "working-bar", "working-text", "cancel-btn", "follow-btn", "approve-btn",
  "reject-btn", "stop-btn", "ctx-btn", "attach-btn", "model-btn", "model-label",
  "model-dropdown", "context-menu", "autopilot-toggle", "input-context-chips",
  "tab-bar", "tab-add-btn", "context-usage-icon", "context-tooltip",
  "context-full-warning", "full-new-tab", "context-toast", "toast-text",
  "toast-dismiss", "input-attachments", "steering-section", "steering-header",
  "steering-list", "steering-count", "slash-popup", "slash-agents-list",
  "slash-steering-list", "slash-skills-list",
];

type ChatState = {
  tabs: Array<{ id: string; name: string; messages: any[] }>;
  activeTabId: string;
  getTab: (id: string) => any;
  routeStreamEvent: (msg: any) => void;
  handlePeerActivity: (msg: any) => void;
  renderChatHistory: (messages: any[]) => void;
};

function installDom(): void {
  document.body.innerHTML = "";
  for (const id of ELEMENT_IDS) {
    const el = document.createElement("div");
    el.id = id;
    document.body.appendChild(el);
  }
  const tabBar = document.getElementById("tab-bar") as HTMLElement;
  tabBar.appendChild(document.getElementById("tab-add-btn") as HTMLElement);
}

function loadChatModules(): ChatState {
  const win = window as unknown as Window & {
    acquireVsCodeApi: () => unknown;
    crypto: Crypto & { randomUUID?: () => string };
    eval: (src: string) => unknown;
  };
  win.acquireVsCodeApi = () => ({ postMessage: () => undefined, getState: () => undefined, setState: () => undefined });
  if (!win.crypto.randomUUID) {
    let n = 0;
    win.crypto.randomUUID = () => `uuid-${++n}`;
  }
  for (const file of MODULES) {
    const src = fs.readFileSync(path.join(CHAT_DIR, file), "utf8");
    win.eval(src);
  }
  return (window as unknown as { ChatState: ChatState }).ChatState;
}

/** Render the spawn tool call in the parent tab (the block's anchor). */
function renderSpawnTool(S: ChatState, tabId: string, toolCallId: string): HTMLElement {
  S.routeStreamEvent({
    type: "chat:toolCall",
    toolCall: { id: toolCallId, name: "peer_spawn_tab", args: { role: "dev-agent" }, status: "running" },
    originTabId: tabId,
  });
  return document.getElementById("tc-" + toolCallId) as HTMLElement;
}
/** One activity payload (the shape the host bridge sends). */
function activityMsg(tabId: string, spawnToolCallId: string, actions: Array<{ name: string; count: number }>, total: number) {
  return {
    type: "chat:peerActivity", tabId, spawnToolCallId,
    agents: [{ tabId: "child-1", role: "dev-agent", title: "Feature Dev", actions, total }],
    total,
  };
}

describe("SA4E-445 — sub-agent activity block below the spawn tool call", () => {
  let S: ChatState;

  beforeEach(() => {
    installDom();
    S = loadChatModules();
  });

  it("renders the block IMMEDIATELY after the spawn tool block", () => {
    const tabId = S.activeTabId;
    const toolEl = renderSpawnTool(S, tabId, "call-1");

    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 2 }], 2));

    const activityEl = toolEl.nextElementSibling as HTMLElement;
    expect(activityEl).toBeTruthy();
    expect(activityEl.className).toContain("oc-peer-activity");
    expect(activityEl.textContent).toContain("Sub-agent activity");
    expect(activityEl.textContent).toContain("dev-agent");
    expect(activityEl.textContent).toContain("Feature Dev");
    expect(activityEl.textContent).toContain("read");
    expect(activityEl.textContent).toContain("2");
  });

  it("updates the SAME element IN PLACE with the new counts", () => {
    const tabId = S.activeTabId;
    const toolEl = renderSpawnTool(S, tabId, "call-1");
    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 2 }], 2));
    const first = toolEl.nextElementSibling as HTMLElement;
    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 5 }, { name: "grep", count: 1 }], 6));
    const second = toolEl.nextElementSibling as HTMLElement;
    expect(second).toBe(first);
    expect(second.textContent).toContain("read");
    expect(second.textContent).toContain("5");
    expect(second.textContent).toContain("grep");
    expect(second.textContent).toContain("6");
  });

  it("stores the activity entry right AFTER the tool entry in the tab model", () => {
    const tabId = S.activeTabId;
    renderSpawnTool(S, tabId, "call-1");

    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 2 }], 2));

    const tab = S.getTab(tabId);
    expect(tab.messages.map((m: any) => m.role)).toEqual(["tool", "peer-activity"]);
    expect(tab.messages[1].anchorToolId).toBe("call-1");
    expect(tab.messages[1].total).toBe(2);
    // AC-7 — the parent's tool block / tool entry is NOT polluted.
    expect(tab.messages[0].agents).toBeUndefined();
    expect((document.getElementById("tc-call-1") as HTMLElement).textContent).not.toContain("Sub-agent activity");
  });

  it("replays the block right after the tool block (tab switch / restore)", () => {
    const tabId = S.activeTabId;
    renderSpawnTool(S, tabId, "call-1");
    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 2 }], 2));
    const tab = S.getTab(tabId);

    S.renderChatHistory(tab.messages);

    const messagesEl = document.getElementById("chat-messages") as HTMLElement;
    const classes = Array.from(messagesEl.children).map((el) => el.className);
    expect(classes).toEqual(["oc-tool status-running", "oc-peer-activity"]);
  });

  it("renders an explicit empty state for an agent with no actions yet", () => {
    const tabId = S.activeTabId;
    const toolEl = renderSpawnTool(S, tabId, "call-1");
    S.handlePeerActivity({
      type: "chat:peerActivity", tabId, spawnToolCallId: "call-1",
      agents: [{ tabId: "child-1", role: "qa-agent", actions: [], total: 0 }],
      total: 0,
    });
    const activityEl = toolEl.nextElementSibling as HTMLElement;
    expect(activityEl.querySelector(".oc-peer-activity-empty")).toBeTruthy();
    expect(activityEl.textContent).toContain("no actions yet");
  });

  it("buffers a payload that arrives BEFORE the spawn tool block", () => {
    const tabId = S.activeTabId;
    S.handlePeerActivity(activityMsg(tabId, "call-1", [{ name: "read", count: 3 }], 3));
    expect(S.getTab(tabId).messages).toHaveLength(0);
    const toolEl = renderSpawnTool(S, tabId, "call-1");
    const activityEl = toolEl.nextElementSibling as HTMLElement;
    expect(activityEl).toBeTruthy();
    expect(activityEl.className).toContain("oc-peer-activity");
    expect(activityEl.textContent).toContain("read");
    expect(S.getTab(tabId).messages.map((m: any) => m.role)).toEqual(["tool", "peer-activity"]);
  });
});
