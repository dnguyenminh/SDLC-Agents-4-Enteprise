// @vitest-environment jsdom
/**
 * SA4E-454 dot 8 — Mục 5 (P0 regression): the SA4E-390 AC6 Model Picker popup
 * was lost when commit 3061986b overwrote chat-model.js with the old KSA-237
 * version and dropped the `explicit` flag from chat:setModel. Restored against
 * `git show 8b1f8dd0:extension/webview-assets/chat/chat-model.js`.
 *
 * Contract:
 *  - click #model-btn opens .model-picker-popup (hidden removed) and does NOT
 *    open the legacy #model-dropdown;
 *  - chat:models stores msg.provider and syncs the model list (with provider
 *    group + Free badge) into the popup via S.buildPickerModels, seeding the
 *    active tab via S.seedActiveTabModel without throwing;
 *  - S.applyTabModel(tab) keeps per-tab models and posts explicit:false;
 *  - host side: chat:setModel explicit:true calls updatePeerTabModel, while
 *    explicit:false/absent never touches the peer registry.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";
import { handleSimpleCase } from "../message-handler/handlers-simple";
import { updatePeerTabModel } from "../../pi-workflow/peer/lifecycle";

vi.mock("../../pi-workflow/peer/lifecycle", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../pi-workflow/peer/lifecycle")>();
  return { ...mod, updatePeerTabModel: vi.fn() };
});

type S = Record<string, any>;

/** Dispatch one extension→webview message through the real window listener. */
function dispatch(msg: Record<string, unknown>): void {
  window.dispatchEvent(new MessageEvent("message", { data: msg }));
}

/** Minimal HandlerCtx whose engine reports the given active tab. */
function ctxFor(activeTabId: string): never {
  return {
    getEngine: () => ({ getActiveTabId: () => activeTabId }),
    sendToWebview: () => undefined,
    workspaceRoot: "/ws",
    getCurrentModel: () => "auto",
    getCurrentMode: () => "manual",
    setCurrentModel: vi.fn(),
    setCurrentMode: vi.fn(),
  } as never;
}

const MODELS_MSG = {
  type: "chat:models",
  provider: "openai",
  models: [
    { id: "gpt-x", name: "GPT X", rateMultiplier: 2 },
    { id: "free-y", name: "Free Y", rateMultiplier: 0 },
  ],
  selected: "gpt-x",
  supportsAuto: true,
};

describe("SA4E-454 dot 8 Muc 5 — webview: model picker popup restored (SA4E-390 AC6)", () => {
  let posted: unknown[];
  beforeEach(() => { posted = []; installChatDom(); });

  it("click #model-btn opens .model-picker-popup and NOT the legacy #model-dropdown", () => {
    const S = loadChatModules(posted) as S;
    const dropdown = document.getElementById("model-dropdown") as HTMLElement;
    dropdown.classList.add("hidden");
    (document.getElementById("model-btn") as HTMLElement).click();
    const popup = document.querySelector(".model-picker-popup") as HTMLElement | null;
    expect(popup).toBeTruthy();
    expect(popup!.classList.contains("hidden")).toBe(false);
    expect(S.modelPicker.isVisible()).toBe(true);
    expect(dropdown.classList.contains("hidden")).toBe(true);
  });

  it("chat:models stores provider, syncs models+provider into the popup, seeds the active tab", () => {
    const S = loadChatModules(posted) as S;
    (document.getElementById("model-btn") as HTMLElement).click(); // create the popup
    dispatch(MODELS_MSG);
    expect(S.currentProvider).toBe("openai");
    expect(S.availableModels).toHaveLength(2);
    const html = (document.querySelector(".model-picker-popup") as HTMLElement).innerHTML;
    expect(html).toContain("GPT X");
    expect(html).toContain("OpenAI"); // provider group label
    expect(html).toContain("Free"); // free badge of free-y
    expect(S.currentModel).toBe("gpt-x");
    expect(S.getTab(S.activeTabId).model).toBe("gpt-x"); // via seedActiveTabModel, no throw
  });

  it("picking a model in the popup posts chat:setModel explicit:true and closes it", () => {
    loadChatModules(posted);
    (document.getElementById("model-btn") as HTMLElement).click();
    dispatch(MODELS_MSG);
    const item = document.querySelector('.model-item[data-model-id="gpt-x"]') as HTMLElement;
    item.click();
    // SA4E-454 dot 8.3: the pick carries the providerId (+ profileId when the
    // host sent one) so the host switches the REAL provider + evicts the host.
    expect(posted).toContainEqual({ type: "chat:setModel", model: "gpt-x", explicit: true, providerId: "openai" });
    const popup = document.querySelector(".model-picker-popup") as HTMLElement;
    expect(popup.classList.contains("hidden")).toBe(true);
  });

  it("S.applyTabModel keeps per-tab models and posts explicit:false only", () => {
    const S = loadChatModules(posted) as S;
    const tabA = S.getTab(S.activeTabId);
    tabA.model = "vision-x";
    const tabB = { id: "tab-b", name: "B", messages: [] };
    S.tabs.push(tabB);
    S.applyTabModel(tabA);
    expect(posted).toContainEqual({ type: "chat:setModel", model: "vision-x", explicit: false });
    S.applyTabModel(tabB); // no saved model → falls back to global, seeds the tab
    expect(tabB.model).toBe(S.currentModel);
    const setMsgs = posted.filter((m) => (m as any).type === "chat:setModel");
    expect(setMsgs).toHaveLength(2);
    expect(setMsgs.every((m) => (m as any).explicit === false)).toBe(true);
    S.setModel("ghost", false); // persistToTab=false must NOT write the active tab
    expect(S.getTab(S.activeTabId).model).toBe("vision-x");
  });

  it("legacy dropdown pick still posts explicit:true and persists to the active tab", () => {
    const S = loadChatModules(posted) as S;
    S.availableModels = [{ id: "m1", name: "M1" }];
    S.supportsAuto = false;
    S.renderModelDropdown();
    const btn = document.querySelector('#model-dropdown button[data-model="m1"]') as HTMLElement;
    btn.click();
    expect(posted).toContainEqual({ type: "chat:setModel", model: "m1", explicit: true });
    expect(S.getTab(S.activeTabId).model).toBe("m1");
  });
});

describe("SA4E-454 dot 8 Muc 5 — host: chat:setModel explicit branch restored", () => {
  beforeEach(() => { vi.mocked(updatePeerTabModel).mockClear(); });

  it("explicit:true calls updatePeerTabModel(activeTabId, model)", async () => {
    const handled = await handleSimpleCase(
      { type: "chat:setModel", model: "vision-x", explicit: true } as never, ctxFor("tab-1"),
    );
    expect(handled).toBe(true);
    expect(updatePeerTabModel).toHaveBeenCalledWith("tab-1", "vision-x");
  });

  it("explicit:false or absent NEVER touches the peer registry", async () => {
    await handleSimpleCase({ type: "chat:setModel", model: "auto", explicit: false } as never, ctxFor("tab-1"));
    await handleSimpleCase({ type: "chat:setModel", model: "m2" } as never, ctxFor("tab-1"));
    expect(updatePeerTabModel).not.toHaveBeenCalled();
  });

  it("a registry failure is fail-open — the model pick never breaks", async () => {
    vi.mocked(updatePeerTabModel).mockImplementation(() => { throw new Error("boom"); });
    const handled = await handleSimpleCase(
      { type: "chat:setModel", model: "m3", explicit: true } as never, ctxFor("tab-9"),
    );
    expect(handled).toBe(true);
  });
});
