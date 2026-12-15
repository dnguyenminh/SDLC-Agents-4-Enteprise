// @vitest-environment jsdom
/**
 * SA4E-454 m3 Bug #2 — `createTabFromHost` (a WORKER tab spawned by the
 * extension) must never be dropped silently at MAX_TABS.
 *
 * UAT 2026-12-14 21:34:19: 2 user tabs + 8 round-1 worker tabs = 10 visible
 * ⇒ all 8 round-2 worker tabs were silently dropped (no tab, no error).
 *
 * Fix: when the bar is full, soft-archive the OLDEST finished sibling worker
 * tab of the same parent (history + the "⚡ child →" nav link are kept —
 * archived tabs stay reachable); when every sibling is still running, the
 * new tab is still created. `createNewTab` (the user "+" button) keeps the
 * hard MAX_TABS cap.
 *
 * SA4E-454 dot 8: all counts are derived from S.MAX_TABS (now 24) — the
 * soft-archive coverage holds at ANY cap, no hardcoded 10.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

/** Spawn one worker tab on behalf of the extension (like peer_spawn_tab). */
function hostTab(S: S, tabId: string, parentTabId: string, title = "worker"): void {
  S.createTabFromHost({ payload: { tabId, parentTabId, title } });
}

describe("SA4E-454 m3 Bug #2 — worker tabs are soft-archived, never dropped", () => {
  beforeEach(() => { installChatDom(); });

  it("archives the oldest finished sibling worker when MAX_TABS is full (history kept)", () => {
    const S = loadChatModules() as S;
    const cap = S.MAX_TABS;
    const parent = S.activeTabId;
    S.createNewTab(); // 2 user tabs
    for (let i = 1; i <= cap - 2; i++) hostTab(S, `w${i}`, parent); // fill to the cap
    expect(S.visibleTabCount()).toBe(cap);

    hostTab(S, "w-next", parent); // full → soft-archive w1, then create w-next

    expect(S.getTab("w1").archived).toBe(true); // oldest finished sibling
    expect(S.getTab("w1").messages).toBeDefined(); // history preserved
    expect(S.getTab("w-next")).toBeTruthy();
    expect(S.getTab("w-next").archived).toBeFalsy();
    expect(S.visibleTabCount()).toBe(cap); // back under the cap
  });

  it("still creates the tab when every sibling worker is running (no silent drop)", () => {
    const S = loadChatModules() as S;
    const cap = S.MAX_TABS;
    const parent = S.activeTabId;
    S.createNewTab();
    for (let i = 1; i <= cap - 2; i++) hostTab(S, `w${i}`, parent);
    for (let i = 1; i <= cap - 2; i++) S.tabRunning[`w${i}`] = true; // all running

    hostTab(S, "w-over", parent);

    expect(S.getTab("w-over")).toBeTruthy();
    expect(S.getTab("w-over").archived).toBeFalsy();
    expect(S.visibleTabCount()).toBe(cap + 1); // over the cap, but never dropped
    expect(S.tabs.filter((t: any) => t.archived).length).toBe(0);
  });

  it("keeps the hard MAX_TABS cap for createNewTab and parent-less host tabs", () => {
    const S = loadChatModules() as S;
    const cap = S.MAX_TABS;
    for (let i = 0; i < cap - 1; i++) S.createNewTab(); // 1 default + (cap-1) = cap visible
    expect(S.visibleTabCount()).toBe(cap);

    S.createNewTab(); // user "+" at the cap → refused
    expect(S.visibleTabCount()).toBe(cap);

    // A host tab WITHOUT parentTabId keeps the old refuse-at-cap behavior.
    S.createTabFromHost({ payload: { tabId: "x1", title: "no-parent" } });
    expect(S.getTab("x1")).toBeNull();
  });
});
