// @vitest-environment jsdom
/**
 * SA4E-454 Đợt 1 — 1D-3: terminal engine events unstick the spinner, and a
 * retryable error renders a working "Thử lại / Continue" button that resends
 * the LAST user prompt through the real send path (chat:userMessage).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules, flushChatFrames } from "./chat-webview-harness";

type ChatState = {
  tabs: Array<any>;
  activeTabId: string;
  isStreaming: boolean;
  lastUserPrompt?: string;
  getTab: (id: string) => any;
  setWorking: (active: boolean, label?: string) => void;
  handleEngineEvent: (msg: any) => void;
  renderError: (msg: any) => void;
  retryLastPrompt: () => boolean;
  sendMessage: () => void;
  getInputText: () => string;
  setInputText: (t: string) => void;
  workingBar: HTMLElement;
};

const posted: Array<any> = [];

const TERMINAL = ["RUN_FINISHED", "RUN_FAILED", "RUN_CANCELLED", "STEP_FAILED", "STEP_ENDED", "ERROR"];

describe("SA4E-454 1D-3 — terminal engine events clear the working bar", () => {
  let S: ChatState;

  beforeEach(() => {
    posted.length = 0;
    localStorage.clear();
    installChatDom();
    S = loadChatModules(posted) as unknown as ChatState;
  });

  it.each(TERMINAL)("%s ⇒ setWorking(false), never re-activates", (event) => {
    S.setWorking(true, "working hard");
    expect(S.workingBar.classList.contains("active")).toBe(true);
    expect(S.isStreaming).toBe(true);

    S.handleEngineEvent({ event, runId: "r1", originTabId: S.activeTabId });

    expect(S.workingBar.classList.contains("active")).toBe(false);
    expect(S.isStreaming).toBe(false);
  });

  it("a non-terminal event still activates the bar", () => {
    S.handleEngineEvent({ event: "RUN_STARTED", runId: "r1", originTabId: S.activeTabId });
    expect(S.workingBar.classList.contains("active")).toBe(true);
    expect(S.isStreaming).toBe(true);
  });

  it("a terminal event for a BACKGROUND tab does not touch the viewed bar", () => {
    S.tabs.push({ id: "bg-tab", name: "BG", messages: [] });
    S.setWorking(true, "viewed tab working");
    S.handleEngineEvent({ event: "RUN_FINISHED", runId: "r9", originTabId: "bg-tab" });
    expect(S.workingBar.classList.contains("active")).toBe(true);
  });
});

describe("SA4E-454 1D-3 — retryable error renders a working Retry button", () => {
  let S: ChatState;
  let messagesEl: HTMLElement;

  beforeEach(() => {
    posted.length = 0;
    localStorage.clear();
    installChatDom();
    S = loadChatModules(posted) as unknown as ChatState;
    messagesEl = document.getElementById("chat-messages") as HTMLElement;
  });

  it("renderError persists retryable on the entry and renders the button", async () => {
    S.renderError({ message: "HTTP 429 Too Many Requests", retryable: true, originTabId: S.activeTabId });
    await flushChatFrames();

    const tab = S.getTab(S.activeTabId);
    expect(tab.messages[tab.messages.length - 1].role).toBe("error");
    expect(tab.messages[tab.messages.length - 1].retryable).toBe(true);

    const errEl = messagesEl.querySelector(".oc-error") as HTMLElement;
    expect(errEl).not.toBeNull();
    const btn = errEl.querySelector(".oc-error-retry") as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.textContent).toContain("Thử lại");
  });

  it("a non-retryable error renders NO button", async () => {
    S.renderError({ message: "boom", retryable: false, originTabId: S.activeTabId });
    await flushChatFrames();
    expect(messagesEl.querySelector(".oc-error-retry")).toBeNull();
    const tab = S.getTab(S.activeTabId);
    expect(tab.messages[tab.messages.length - 1].retryable).toBe(false);
  });

  it("clicking Retry resends the LAST prompt through the real chat:userMessage path", async () => {
    // Simulate a previously sent prompt (sendMessage records it).
    S.setInputText("fix the 429 handler");
    S.sendMessage();
    expect(S.lastUserPrompt).toBe("fix the 429 handler");
    expect(posted.some((m) => m.type === "chat:userMessage" && m.text === "fix the 429 handler")).toBe(true);
    posted.length = 0;

    S.renderError({ message: "HTTP 429", retryable: true, originTabId: S.activeTabId });
    await flushChatFrames();

    const btn = messagesEl.querySelector(".oc-error-retry") as HTMLButtonElement;
    btn.click();

    // The retry posted a fresh chat:userMessage with the last prompt (the
    // send path clears the input afterwards, as for any typed message).
    const resent = posted.filter((m) => m.type === "chat:userMessage");
    expect(resent.length).toBe(1);
    expect(resent[0].text).toBe("fix the 429 handler");
    expect(resent[0].tabId).toBe(S.activeTabId);
  });

  it("retryLastPrompt is a no-op without a remembered prompt", () => {
    expect(S.retryLastPrompt()).toBe(false);
    expect(posted.filter((m) => m.type === "chat:userMessage").length).toBe(0);
  });
});

describe("SA4E-454 Đợt 2 review fix — retryLastPrompt reads the ACTIVE tab's transcript", () => {
  let S: ChatState;

  beforeEach(() => {
    posted.length = 0;
    localStorage.clear();
    installChatDom();
    S = loadChatModules(posted) as unknown as ChatState;
  });

  it("cross-tab: retry resends the VIEWED tab's last user message, not another tab's", () => {
    // Tab A (default) sends its own prompt.
    S.setInputText("prompt of tab A");
    S.sendMessage();
    // Switch to tab B and send there.
    S.tabs.push({ id: "tab-b", name: "B", messages: [] });
    S.activeTabId = "tab-b";
    S.setInputText("prompt of tab B");
    S.sendMessage();
    posted.length = 0;

    expect(S.retryLastPrompt()).toBe(true);
    const resent = posted.filter((m) => m.type === "chat:userMessage");
    expect(resent.length).toBe(1);
    expect(resent[0].text).toBe("prompt of tab B");
    expect(resent[0].tabId).toBe("tab-b");
  });

  it("reload: with lastUserPrompt gone, retry still reads tab.messages of the active tab", () => {
    S.setInputText("survives reload");
    S.sendMessage();
    expect(S.lastUserPrompt).toBe("survives reload");

    // Simulate a webview reload: modules re-eval ⇒ lastUserPrompt is empty,
    // the persisted tabs (with their messages) are restored.
    const persistedTabs = S.tabs;
    const persistedActive = S.activeTabId;
    installChatDom();
    const S2 = loadChatModules(posted) as unknown as ChatState;
    S2.tabs = persistedTabs;
    S2.activeTabId = persistedActive;
    expect(S2.lastUserPrompt).toBeUndefined();
    posted.length = 0;

    expect(S2.retryLastPrompt()).toBe(true);
    const resent = posted.filter((m) => m.type === "chat:userMessage");
    expect(resent.length).toBe(1);
    expect(resent[0].text).toBe("survives reload");
    expect(resent[0].tabId).toBe(persistedActive);
  });

  it("reload: a tab whose transcript has only assistant/error entries falls back safely", () => {
    const tab = S.getTab(S.activeTabId);
    tab.messages.push({ role: "assistant", content: "answer", timestamp: "t" });
    tab.messages.push({ role: "error", content: "boom", retryable: true, timestamp: "t" });
    // lastUserPrompt was never set on this fresh state ⇒ no resend.
    expect(S.retryLastPrompt()).toBe(false);
    expect(posted.filter((m) => m.type === "chat:userMessage").length).toBe(0);
  });
});
