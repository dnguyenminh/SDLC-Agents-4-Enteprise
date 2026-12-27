// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.1 — Muc 3: Left Subagent Rail (master-detail).
 *  - auto-hides when the session has no subagent;
 *  - lists every spawned worker/verifier with a live status dot + compact
 *    usage meta, grouped by round (Doers / Verifiers), coordinator pinned;
 *  - 4 filter pills (All/Running/Done/Failed), collapsible rail;
 *  - clicking an item switches the detail pane to the subagent, the back bar
 *    returns to the coordinator;
 *  - status/token/tool updates land IN PLACE (peer inbound/settled, live
 *    context events) without a full rail rebuild.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

function items(S: S): NodeListOf<HTMLElement> {
  return document.querySelectorAll('#subagent-rail .subagent-item:not(.coordinator)');
}

describe("SA4E-454 dot 8.1 Muc 3 — Left Subagent Rail", () => {
  beforeEach(() => { installChatDom(); });

  it("auto-hides when there is no subagent, appears on the first spawn", () => {
    const S = loadChatModules() as S;
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    expect(rail.classList.contains("hidden")).toBe(true);
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: S.activeTabId, title: "dev" } });
    expect(rail.classList.contains("hidden")).toBe(false);
    expect(items(S).length).toBe(1);
    expect(items(S)[0].getAttribute("data-tab-id")).toBe("w1");
    expect(items(S)[0].className).toContain("status-pending");
  });

  it("rail is ISOLATED per active root tab (root1 workers hidden while Chat 2 is active)", () => {
    const S = loadChatModules() as S;
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: S.activeTabId } });
    expect(items(S).length).toBe(1); // root1 active → w1 visible
    S.createNewTab(); // root2 (empty) becomes active
    expect(rail.classList.contains("hidden")).toBe(true); // root2 has no subagent → hidden
    const root2 = S.tabs[S.tabs.length - 1].id;
    S.createTabFromHost({ payload: { tabId: "w2", parentTabId: root2 } });
    expect(items(S).length).toBe(1); // ONLY w2 (root2) — w1 of root1 is NOT shown
    expect(items(S)[0].getAttribute("data-tab-id")).toBe("w2");
    expect((rail.querySelector(".subagent-item.coordinator") as HTMLElement).getAttribute("data-tab-id")).toBe(root2);
  });

  it("a background root event doesn't leak; switching back restores the root's rail", () => {
    const S = loadChatModules() as S;
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    const root1 = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root1 } });
    S.createNewTab();
    const root2 = S.tabs[S.tabs.length - 1].id;
    S.createTabFromHost({ payload: { tabId: "w2", parentTabId: root2 } });
    S.updateSubagentRailItem("w1"); // a background root1 event must NOT reveal w1
    expect(items(S)[0].getAttribute("data-tab-id")).toBe("w2");
    S.switchToTab(root1); // back to root1 → its own worker is shown
    expect(items(S)[0].getAttribute("data-tab-id")).toBe("w1");
    expect((rail.querySelector(".subagent-item.coordinator") as HTMLElement).getAttribute("data-tab-id")).toBe(root1);
    S.switchToTab("w1"); // viewing w1 keeps root1's rail (activeRootTabId still root1)
    expect(items(S)[0].getAttribute("data-tab-id")).toBe("w1");
  });

  it("pinned coordinator + Round groups (Doers / Verifiers)", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, role: "dev-agent", round: 1 } });
    S.createTabFromHost({ payload: { tabId: "w2", parentTabId: root, role: "dev-agent", round: 1 } });
    S.createTabFromHost({ payload: { tabId: "v1", parentTabId: root, role: "qa-agent", round: 2, isVerifier: true } });
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    const coord = rail.querySelector(".subagent-item.coordinator") as HTMLElement;
    expect(coord.getAttribute("data-tab-id")).toBe(root);
    expect(coord.textContent).toContain("★");
    expect(rail.textContent).toContain("Round 1 · Doers (2)");
    expect(rail.textContent).toContain("Round 2 · Verifiers (1)");
  });

  it("4 filter pills; Failed filter hides non-failed items", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root } });
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    expect(rail.querySelectorAll(".subagent-pill").length).toBe(4);
    (rail.querySelector('.subagent-pill[data-filter="failed"]') as HTMLElement)
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.railFilter).toBe("failed");
    expect(items(S).length).toBe(0); // pending worker filtered out
  });

  it("click a subagent switches the detail pane; back bar returns to coordinator", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root } });
    (items(S)[0] as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.activeTabId).toBe("w1");
    const backBar = document.getElementById("subagent-back-bar") as HTMLElement;
    expect(backBar.classList.contains("hidden")).toBe(false);
    expect((document.getElementById("subagent-back-label") as HTMLElement).textContent)
      .toBe(S.getTab(root).name);
    (document.getElementById("subagent-back-btn") as HTMLElement)
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.activeTabId).toBe(root);
    expect(backBar.classList.contains("hidden")).toBe(true);
  });

  it("status + toolCount + usage update IN PLACE (peer inbound/settled, live ctx)", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, role: "dev-agent" } });
    const item = () => items(S)[0];
    // Live context event lands on the rail meta (still on the coordinator).
    S.handleContextUpdate({ tabId: "w1", tokenCount: 35100, maxTokens: 128000 });
    expect((item().querySelector(".subagent-meta") as HTMLElement).textContent)
      .toContain("35.1K / 128K (27%)");
    // peer inbound → running; tool count via tabroute path; settled → done.
    S.handlePeerInbound({ tabId: "w1", fromTabId: root, fromAgentName: "root", taskId: "t1" });
    expect(item().className).toContain("status-running");
    S.getTab("w1").toolCount = 3;
    S.updateSubagentRailItem("w1");
    expect((item().querySelector(".subagent-meta") as HTMLElement).textContent).toContain("3 tools");
    S.handlePeerTurnSettled({ tabId: "w1", ok: true, taskId: "t1" });
    expect(item().className).toContain("status-done");
    expect((document.getElementById("subagent-rail") as HTMLElement).textContent)
      .toContain("Subagents (1/1)");
  });

  it("collapse button shrinks the rail to the badge strip", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root } });
    const rail = document.getElementById("subagent-rail") as HTMLElement;
    (rail.querySelector(".subagent-rail-toggle") as HTMLElement)
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(S.railCollapsed).toBe(true);
    expect(rail.classList.contains("collapsed")).toBe(true);
    expect(rail.querySelector(".subagent-collapsed-badge")?.textContent).toBe("1");
  });
});
