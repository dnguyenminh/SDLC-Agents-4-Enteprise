// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.1 — Muc 3 rewrite: the TAB BAR shows ROOT tabs only
 * (MAX_TABS = 10 root sessions; subagent tabs live in the Left Subagent
 * Rail). Master-detail: clicking a root returns to its last viewed child;
 * closing a root archives its children too. The archived-tabs popover
 * button is GONE.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

/** Spawn one worker tab on behalf of the extension (like peer_spawn_tab). */
function hostTab(S: S, tabId: string, parentTabId: string, title = "worker"): void {
  S.createTabFromHost({ payload: { tabId, parentTabId, title } });
}

describe("SA4E-454 dot 8.1 — tab bar renders ROOT tabs only (master-detail)", () => {
  beforeEach(() => { installChatDom(); });

  it("worker tabs NEVER appear on the bar and do not count toward MAX_TABS", () => {
    const S = loadChatModules() as S;
    expect(S.MAX_TABS).toBe(10);
    const parent = S.tabs[0].id;
    for (let i = 1; i <= 20; i++) hostTab(S, `w${i}`, parent);
    // 20 workers exist in the model…
    expect(S.tabs.length).toBe(21);
    // …but the bar renders ONLY the root + no archived button exists.
    expect(document.querySelectorAll(".tab-item").length).toBe(1);
    expect(document.getElementById("tab-archived-btn")).toBeNull();
    expect(S.visibleTabCount()).toBe(1); // root only
  });

  it("createNewTab is capped at MAX_TABS ROOT tabs (10)", () => {
    const S = loadChatModules() as S;
    for (let i = 0; i < S.MAX_TABS; i++) S.createNewTab();
    expect(S.visibleTabCount()).toBe(S.MAX_TABS);
    const addBtn = document.getElementById("tab-add-btn") as HTMLElement;
    expect(addBtn.disabled).toBe(true);
    expect(addBtn.title).toBe(`Maximum ${S.MAX_TABS} tabs`);
    S.createNewTab(); // refused
    expect(S.visibleTabCount()).toBe(S.MAX_TABS);
  });

  it("clicking a root returns to its last viewed child (lastViewedByRoot)", () => {
    const S = loadChatModules() as S;
    const root1 = S.tabs[0].id;
    hostTab(S, "w1", root1);
    S.createNewTab(); // second ROOT session
    const root2 = S.tabs[S.tabs.length - 1].id;
    S.switchToTab("w1"); // view the child under root1 (via the rail)
    expect(S.lastViewedByRoot[root1]).toBe("w1");
    S.switchToTab(root2); // now viewing the other session
    const root1El = document.querySelector('.tab-item[data-tab-id="' + root1 + '"]') as HTMLElement;
    root1El.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.activeTabId).toBe("w1"); // master-detail: back to the child
  });

  it("closing a ROOT tab archives its subagent children too", () => {
    const S = loadChatModules() as S;
    const root1 = S.tabs[0].id;
    hostTab(S, "w1", root1);
    hostTab(S, "w2", root1);
    S.createNewTab(); // keep a second root so closeTab passes the >=1 guard
    S.closeTab(root1);
    expect(S.getTab(root1).archived).toBe(true);
    expect(S.getTab("w1").archived).toBe(true);
    expect(S.getTab("w2").archived).toBe(true);
    expect(S.visibleTabCount()).toBe(1);
    expect(document.querySelectorAll(".tab-item").length).toBe(1);
  });

  it("a parent-less host tab is still refused at the root cap", () => {
    const S = loadChatModules() as S;
    for (let i = 0; i < S.MAX_TABS; i++) S.createNewTab();
    S.createTabFromHost({ payload: { tabId: "x1", title: "no-parent" } });
    expect(S.getTab("x1")).toBeNull();
  });
});
