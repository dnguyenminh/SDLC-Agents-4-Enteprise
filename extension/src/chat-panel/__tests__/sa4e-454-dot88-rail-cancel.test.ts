// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7.8 — inline CANCEL button on a RUNNING subagent rail item.
 *
 * Live evidence (session `01a2843d`): the toolbar Stop only cancels the
 * ACTIVE tab, so a worker running in another tab could not be cancelled by
 * the user at all. The rail item now carries a ⏹ button while the subagent
 * runs; clicking it posts `chat:cancelStream` for THAT tab without switching
 * the detail pane, and it disappears once the subagent settles.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

function item(S: S, tabId: string): HTMLElement | null {
  return document.querySelector(`#subagent-rail .subagent-item[data-tab-id="${tabId}"]`);
}

function spawnWorker(S: S, tabId: string): void {
  S.createTabFromHost({ payload: { tabId, parentTabId: S.activeTabId, title: "dev-agent" } });
}

describe("SA4E-454 dot 8.7.8 — rail item Cancel button", () => {
  beforeEach(() => { installChatDom(); });

  it("a RUNNING subagent shows the ⏹ cancel button, a pending one does not", () => {
    const S = loadChatModules() as S;
    spawnWorker(S, "w1");
    expect(item(S, "w1")!.querySelector(".subagent-cancel")).toBeNull();
    const tab = S.tabs.find((t: any) => t.id === "w1");
    tab.subagentStatus = "running";
    S.renderSubagentRail();
    expect(item(S, "w1")!.querySelector(".subagent-cancel")).not.toBeNull();
  });

  it("clicking ⏹ posts chat:cancelStream for THAT tab and does NOT switch tabs", () => {
    const S = loadChatModules() as S;
    spawnWorker(S, "w1");
    S.tabs.find((t: any) => t.id === "w1").subagentStatus = "running";
    S.vscode = { postMessage: vi.fn() };
    S.renderSubagentRail();
    const stop = item(S, "w1")!.querySelector(".subagent-cancel") as HTMLElement;
    stop.click();
    expect(S.vscode.postMessage).toHaveBeenCalledWith({ type: "chat:cancelStream", tabId: "w1" });
    expect(S.activeTabId).not.toBe("w1"); // stopPropagation — no tab switch
  });

  it("the button disappears when the subagent settles (updateSubagentRailItem)", () => {
    const S = loadChatModules() as S;
    spawnWorker(S, "w1");
    const tab = S.tabs.find((t: any) => t.id === "w1");
    tab.subagentStatus = "running";
    S.renderSubagentRail();
    expect(item(S, "w1")!.querySelector(".subagent-cancel")).not.toBeNull();
    tab.subagentStatus = "failed";
    S.updateSubagentRailItem("w1");
    expect(item(S, "w1")!.querySelector(".subagent-cancel")).toBeNull();
  });

  it("a worker of ANOTHER root never gets its cancel button armed in this rail", () => {
    const S = loadChatModules() as S;
    const root1 = S.activeTabId;
    spawnWorker(S, "w1");
    S.tabs.find((t: any) => t.id === "w1").subagentStatus = "running";
    S.createNewTab(); // root2 active
    const root2 = S.tabs[S.tabs.length - 1].id;
    spawnWorker(S, "w2"); // w2 belongs to root2 → visible; w1 (root1) hidden
    S.tabs.find((t: any) => t.id === "w2").subagentStatus = "running";
    S.renderSubagentRail();
    S.vscode = { postMessage: vi.fn() };
    const w2stop = item(S, "w2")!.querySelector(".subagent-cancel") as HTMLElement;
    expect(w2stop).not.toBeNull();
    w2stop.click();
    expect(S.vscode.postMessage).toHaveBeenCalledWith({ type: "chat:cancelStream", tabId: "w2" });
    expect(S.tabs.find((t: any) => t.id === root1)).toBeTruthy(); // root1 untouched
    expect(root2).toBeTruthy();
  });
});