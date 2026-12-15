// @vitest-environment jsdom
/**
 * SA4E-454 dot 8 — Mục 4: MAX_TABS = 24 (a full multi-agent session creates
 * ~18 tabs), horizontal wheel scroll on #tab-bar, and the archived-tabs
 * quick-view button + popover at the end of the bar.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

/** Spawn one worker tab on behalf of the extension (like peer_spawn_tab). */
function hostTab(S: S, tabId: string, parentTabId: string, title = "worker"): void {
  S.createTabFromHost({ payload: { tabId, parentTabId, title } });
}

/** Fill the bar with `count` worker tabs under the default (parent) tab. */
function fillWorkers(S: S, count: number): void {
  const parent = S.tabs[0].id;
  for (let i = 1; i <= count; i++) hostTab(S, `w${i}`, parent, `w${i}`);
}

function archivedBtn(): HTMLElement {
  return document.getElementById("tab-archived-btn") as HTMLElement;
}

/** Click the archived button and return the opened popover. */
function openArchivedPopover(): HTMLElement {
  archivedBtn().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return document.querySelector(".tab-archived-popover") as HTMLElement;
}

/** The button is visible and shows the archived count (badge + aria-label). */
function expectArchivedBadge(count: number): void {
  const btn = archivedBtn();
  expect(btn.style.display).not.toBe("none");
  expect((btn.querySelector(".tab-archived-count") as HTMLElement).textContent).toBe(String(count));
  expect(btn.getAttribute("aria-label")).toBe(`Archived tabs (${count})`);
}

describe("SA4E-454 dot 8 — tab bar capacity + archived popover", () => {
  beforeEach(() => { installChatDom(); });

  it("18 tabs are ALL visible; archived button hidden; tooltip is dynamic", () => {
    const S = loadChatModules() as S;
    expect(S.MAX_TABS).toBe(24);
    fillWorkers(S, 17);
    expect(S.visibleTabCount()).toBe(18);
    expect(S.tabs.filter((t: any) => t.archived).length).toBe(0);
    expect(archivedBtn().style.display).toBe("none");
    const addTitle = (document.getElementById("tab-add-btn") as HTMLElement).title;
    expect(addTitle).not.toContain("Maximum 10");
  });

  it("past MAX_TABS the oldest worker is archived; popover restores it", () => {
    const S = loadChatModules() as S;
    fillWorkers(S, S.MAX_TABS - 1);
    hostTab(S, "w-extra", S.tabs[0].id, "extra");
    expect(S.getTab("w1").archived).toBe(true);
    expect(S.visibleTabCount()).toBe(S.MAX_TABS);
    const addBtn = document.getElementById("tab-add-btn") as HTMLElement;
    expect(addBtn.title).toBe(`Maximum ${S.MAX_TABS} tabs`);
    expectArchivedBadge(1);
    const item = openArchivedPopover().querySelector(".tab-archived-item") as HTMLElement;
    expect(item.getAttribute("data-tab-id")).toBe("w1");
    expect(item.textContent).toContain("w1");
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.getTab("w1").archived).toBe(false); // restored onto the bar
    expect(S.activeTabId).toBe("w1"); // …and switched to immediately
    expect(document.querySelector(".tab-archived-popover")).toBeNull(); // popover closed
  });

  it("Escape and outside click close the popover", () => {
    const S = loadChatModules() as S;
    fillWorkers(S, S.MAX_TABS - 1);
    hostTab(S, "w-extra", S.tabs[0].id, "extra");
    expect(openArchivedPopover()).toBeTruthy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".tab-archived-popover")).toBeNull();
    expect(openArchivedPopover()).toBeTruthy();
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector(".tab-archived-popover")).toBeNull();
  });
});
