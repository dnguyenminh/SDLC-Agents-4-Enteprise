// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.1 — Muc 2: context-usage is VISIBLE in every state:
 *  - a compact text label "35.1K / 128K (27%)" next to the arc gauge,
 *    updated realtime by tab:contextUpdate with safe/warning/critical/full
 *    classes;
 *  - the breakdown NEVER freezes or resets after a live (breakdown-less)
 *    update — conversation is re-derived from the last known split;
 *  - the Context Details popup re-renders LIVE while open in context-mode;
 *  - a background subagent tab's usage refreshes its rail item in place
 *    (never the header icon).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type S = Record<string, any>;

function installPopupDom(): void {
  const popup = document.createElement("div");
  popup.id = "oc-sidebar-popup";
  popup.className = "oc-popup hidden";
  document.body.appendChild(popup);
  for (const id of ["oc-popup-backdrop", "oc-popup-title", "oc-popup-content", "oc-popup-close"]) {
    const el = document.createElement("div");
    el.id = id;
    document.body.appendChild(el);
  }
}

describe("SA4E-454 dot 8.1 Muc 2 — context-usage label realtime", () => {
  beforeEach(() => { installChatDom(); installPopupDom(); });

  it("label shows the compact text + threshold class on every update", () => {
    const S = loadChatModules() as S;
    const label = document.getElementById("context-usage-label") as HTMLElement;
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 35100, maxTokens: 128000 });
    expect(label.textContent).toBe("35.1K / 128K (27%)");
    expect(label.className).toBe("context-usage-label safe");

    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 83200, maxTokens: 128000 });
    expect(label.textContent).toBe("83.2K / 128K (65%)");
    expect(label.className).toBe("context-usage-label warning");

    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 108800, maxTokens: 128000 });
    expect(label.className).toBe("context-usage-label critical");

    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 128000, maxTokens: 128000 });
    expect(label.className).toBe("context-usage-label full");
  });

  it("a live payload WITHOUT breakdown derives conversation from the kept split", () => {
    const S = loadChatModules() as S;
    const tab = S.getTab(S.activeTabId);
    tab.breakdown = { conversation: 5, mcpTools: 10, steering: 5 };
    S.handleContextUpdate({ tabId: S.activeTabId, tokenCount: 64000, maxTokens: 128000 });
    // pct=50 → conversation = 50 - 10 - 5 = 35 (never wiped / frozen at 5)
    const tooltip = (document.getElementById("context-tooltip") as HTMLElement).innerHTML;
    expect(tooltip).toContain("Conversation");
    expect(tooltip).toContain("35%");
    // The sidebar got the KEPT breakdown (not undefined).
    expect(S.currentContextUsage.breakdown).toBeTruthy();
    expect(S.currentContextUsage.breakdown.steering).toBe(5);
  });

  it("Context Details popup re-renders live while open in context-mode", () => {
    const S = loadChatModules() as S;
    S.openSidebarPopup("Context Details", "OLD-CONTENT", "context");
    const popup = document.getElementById("oc-sidebar-popup") as HTMLElement;
    const content = document.getElementById("oc-popup-content") as HTMLElement;
    expect(popup.classList.contains("hidden")).toBe(false);
    expect(popup.classList.contains("context-mode")).toBe(true);
    S.updateSidebarContext(1000, 128000, { conversation: 1, mcpTools: 0, steering: 0 });
    expect(content.innerHTML).toContain("Context Usage"); // rebuilt, not "OLD-CONTENT"
    expect(content.innerHTML).not.toContain("OLD-CONTENT");
  });

  it("a BACKGROUND subagent tab updates its rail item, never the header icon", () => {
    const S = loadChatModules() as S;
    const root = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: "w1", parentTabId: root, title: "dev" } });
    S.handleContextUpdate({ tabId: root, tokenCount: 1000, maxTokens: 128000 }); // viewed state
    const label = document.getElementById("context-usage-label") as HTMLElement;
    S.handleContextUpdate({ tabId: "w1", tokenCount: 35100, maxTokens: 128000 });
    // Header label still shows the VIEWED tab (1000/128000 = 1%).
    expect(label.textContent).toBe("1K / 128K (1%)");
    // Rail item shows the worker's own usage in place.
    const item = document.querySelector('.subagent-item[data-tab-id="w1"] .subagent-meta') as HTMLElement;
    expect(item.textContent).toContain("35.1K / 128K (27%)");
  });
});
