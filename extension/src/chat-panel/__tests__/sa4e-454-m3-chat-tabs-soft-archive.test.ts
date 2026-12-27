// @vitest-environment jsdom
/**
 * SA4E-454 m3 Bug #2 — `createTabFromHost` (a WORKER tab spawned by the
 * extension) must never be dropped silently at MAX_TABS.
 *
 * UAT 2026-12-14 21:34:19: 2 user tabs + 8 round-1 worker tabs = 10 visible
 * ⇒ all 8 round-2 worker tabs were silently dropped (no tab, no error).
 *
 * SA4E-454 dot 8.1 Muc 3 rewrite: the tab bar renders ROOT tabs only and
 * MAX_TABS (10) counts ROOT sessions only — worker tabs live in the Left
 * Subagent Rail, so a worker tab is ALWAYS created, at ANY root count, and
 * is never soft-archived to free a bar slot. Only a parent-less host tab is
 * refused at the cap (createNewTab keeps the hard cap).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

/** Spawn one worker tab on behalf of the extension (like peer_spawn_tab). */
function hostTab(S: S, tabId: string, parentTabId: string, title = "worker"): void {
  S.createTabFromHost({ payload: { tabId, parentTabId, title } });
}

describe("SA4E-454 dot 8.1 — worker tabs are never capped or dropped", () => {
  beforeEach(() => { installChatDom(); });

  it("worker tabs are ALWAYS created even when the root cap is full", () => {
    const S = loadChatModules() as S;
    const cap = S.MAX_TABS;
    const parent = S.activeTabId;
    S.createNewTab(); // 2 root sessions
    for (let i = 0; i < cap - 2; i++) S.createNewTab(); // fill roots to the cap
    expect(S.visibleTabCount()).toBe(cap);

    for (let i = 1; i <= 12; i++) hostTab(S, `w${i}`, parent); // 12 workers on top

    for (let i = 1; i <= 12; i++) {
      expect(S.getTab(`w${i}`)).toBeTruthy();
      expect(S.getTab(`w${i}`).archived).toBeFalsy();
      expect(S.getTab(`w${i}`).parentTabId).toBe(parent);
    }
    expect(S.visibleTabCount()).toBe(cap); // workers never counted
    expect(S.tabs.filter((t: any) => t.archived).length).toBe(0);
  });

  it("keeps the hard MAX_TABS cap for createNewTab and parent-less host tabs", () => {
    const S = loadChatModules() as S;
    const cap = S.MAX_TABS;
    for (let i = 0; i < cap - 1; i++) S.createNewTab(); // 1 default + (cap-1) = cap roots
    expect(S.visibleTabCount()).toBe(cap);

    S.createNewTab(); // user "+" at the cap → refused
    expect(S.visibleTabCount()).toBe(cap);

    // A host tab WITHOUT parentTabId keeps the old refuse-at-cap behavior.
    S.createTabFromHost({ payload: { tabId: "x1", title: "no-parent" } });
    expect(S.getTab("x1")).toBeNull();
  });

  it("worker tabs carry the rail fields and never render on the bar", () => {
    const S = loadChatModules() as S;
    const parent = S.activeTabId;
    hostTab(S, "w1", parent);
    const w = S.getTab("w1");
    expect(w.subagentStatus).toBe("pending");
    expect(w.toolCount).toBe(0);
    expect(w.isVerifier).toBe(false);
    hostTab(S, "w2", parent);
    S.createTabFromHost({
      payload: { tabId: "v1", parentTabId: parent, title: "verifier", role: "qa-agent", round: 2, isVerifier: true },
    });
    const v = S.getTab("v1");
    expect(v.role).toBe("qa-agent");
    expect(v.round).toBe(2);
    expect(v.isVerifier).toBe(true);
    // The bar shows ONLY the root session.
    expect(document.querySelectorAll(".tab-item").length).toBe(1);
  });
});
