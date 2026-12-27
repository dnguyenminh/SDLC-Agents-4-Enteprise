// @vitest-environment jsdom
/**
 * SA4E-454 Đợt 1 — 1C: the UX Context Notice is REALLY wired.
 *
 * Contract under test (webview-assets/chat):
 *  - chat-core.js resolves #context-notice / #context-notice-content /
 *    #context-notice-dismiss (no dead refs);
 *  - tab:contextUpdate stores tab.modelId and drives updateContextNotice
 *    with the REAL maxTokens;
 *  - ≤16384 ⇒ amber-warning banner, 16385..32768 ⇒ info-pill, >32768 ⇒ hidden;
 *  - dismiss persists (tabId|modelId) in localStorage and a different model
 *    shows the notice again;
 *  - switching tabs re-evaluates the notice for the SHOWN tab.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type ChatState = {
  tabs: Array<any>;
  activeTabId: string;
  getTab: (id: string) => any;
  handleContextUpdate: (p: any) => void;
  updateContextNotice: (maxTokens: number, tabId: string, modelId?: string) => void;
  switchToTab: (id: string) => void;
  contextNotice: HTMLElement;
  contextNoticeContent: HTMLElement;
  contextNoticeDismiss: HTMLElement;
};

/** Digits only — locale-safe comparison of the rendered maxTokens. */
const digits = (el: HTMLElement): string => (el.textContent || "").replace(/[^0-9]/g, "");

describe("SA4E-454 1C — UX Context Notice wiring", () => {
  let S: ChatState;
  let notice: HTMLElement;
  let content: HTMLElement;
  let dismiss: HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    installChatDom();
    S = loadChatModules() as unknown as ChatState;
    notice = document.getElementById("context-notice") as HTMLElement;
    content = document.getElementById("context-notice-content") as HTMLElement;
    dismiss = document.getElementById("context-notice-dismiss") as HTMLElement;
  });

  it("chat-core resolves the three notice DOM refs (no dead wiring)", () => {
    expect(S.contextNotice).toBe(notice);
    expect(S.contextNoticeContent).toBe(content);
    expect(S.contextNoticeDismiss).toBe(dismiss);
  });

  it("≤16384 ⇒ amber-warning banner showing the REAL maxTokens", () => {
    S.updateContextNotice(16384, S.activeTabId, "m-small");
    expect(notice.classList.contains("visible")).toBe(true);
    expect(notice.classList.contains("amber-warning")).toBe(true);
    expect(digits(content)).toContain("16384");
  });

  it("16385..32768 ⇒ info-pill showing the REAL maxTokens", () => {
    S.updateContextNotice(32768, S.activeTabId, "m-mid");
    expect(notice.classList.contains("visible")).toBe(true);
    expect(notice.classList.contains("info-pill")).toBe(true);
    expect(digits(content)).toContain("32768");
  });

  it(">32768 (and 0) ⇒ hidden", () => {
    S.updateContextNotice(65536, S.activeTabId, "m-big");
    expect(notice.classList.contains("hidden")).toBe(true);
    S.updateContextNotice(32769, S.activeTabId, "m-big");
    expect(notice.classList.contains("hidden")).toBe(true);
    S.updateContextNotice(0, S.activeTabId, "m-big");
    expect(notice.classList.contains("hidden")).toBe(true);
  });

  it("tab:contextUpdate stores tab.modelId and drives the notice with real maxTokens", () => {
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 1200, maxTokens: 16384, modelId: "m-16k" });
    expect(S.getTab(S.activeTabId).modelId).toBe("m-16k");
    expect(notice.classList.contains("visible")).toBe(true);
    expect(notice.classList.contains("amber-warning")).toBe(true);
    expect(digits(content)).toContain("16384");
  });

  it("dismiss persists (tabId|modelId); same model stays hidden, another model shows again", () => {
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 100, maxTokens: 16384, modelId: "m-a" });
    expect(notice.classList.contains("visible")).toBe(true);

    dismiss.click();
    expect(notice.classList.contains("hidden")).toBe(true);
    const stored = JSON.parse(localStorage.getItem("sdlc.context-notice.dismissed") || "{}");
    expect(Object.keys(stored)).toEqual([`${S.activeTabId}|m-a`]);

    // Same tab + same model ⇒ still hidden.
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 200, maxTokens: 16384, modelId: "m-a" });
    expect(notice.classList.contains("hidden")).toBe(true);

    // A different model on the same tab ⇒ visible again.
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 300, maxTokens: 16384, modelId: "m-b" });
    expect(notice.classList.contains("visible")).toBe(true);
  });

  it("switching tabs re-evaluates the notice for the SHOWN tab", () => {
    S.tabs.push({ id: "tab-32k", name: "Big", messages: [], tokenCount: 10, maxTokens: 32768, modelId: "m-32k" });
    S.switchToTab("tab-32k");
    expect(S.activeTabId).toBe("tab-32k");
    expect(notice.classList.contains("visible")).toBe(true);
    expect(notice.classList.contains("info-pill")).toBe(true);
    expect(digits(content)).toContain("32768");
  });
});
