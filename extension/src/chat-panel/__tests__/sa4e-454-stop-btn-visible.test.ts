// @vitest-environment jsdom
/**
 * SA4E-454 — the Stop button + Working bar must SURVIVE a long planning turn.
 *
 * Live evidence (tab `84d8ef4a`): `sendMessage()` called `setWorking(true)` but
 * never set `S.tabRunning[activeTabId]`, so the next `refreshWorkingBar()` (tab
 * switch / any event) saw `running=false` and HID `#stop-btn` + the Working bar
 * while the StrategyDecider was still retrying — the user could not Stop. These
 * tests pin the fix: sendMessage marks the tab running, and the turn-end paths
 * (setGraphDone / chat:error) clear it so the button does not resurrect.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules } from "./chat-webview-harness";

type ChatState = {
  activeTabId: string;
  tabRunning: Record<string, boolean>;
  workingBar: HTMLElement;
  setInputText: (t: string) => void;
  sendMessage: () => void;
  setGraphDone: () => void;
  refreshWorkingBar: () => void;
};

function stopBtnDisplay(): string {
  return (document.getElementById("stop-btn") as HTMLElement).style.display;
}

describe("SA4E-454 — sendMessage marks the tab running so #stop-btn survives", () => {
  let S: ChatState;

  beforeEach(() => {
    installChatDom();
    S = loadChatModules([]) as unknown as ChatState;
  });

  it("sendMessage sets tabRunning[activeTabId]=true and refreshWorkingBar keeps #stop-btn", () => {
    S.setInputText("review the whole project");
    S.sendMessage();

    expect(S.tabRunning[S.activeTabId]).toBe(true); // the send path marked it …
    S.refreshWorkingBar(); // … a later refresh must NOT hide the Stop button
    expect(stopBtnDisplay()).toBe("inline-flex");
    expect(S.workingBar.classList.contains("active")).toBe(true);
  });

  it("setGraphDone clears tabRunning so the Stop button does NOT resurrect", () => {
    S.setInputText("review the whole project");
    S.sendMessage();
    expect(S.tabRunning[S.activeTabId]).toBe(true);

    S.setGraphDone(); // the turn completed
    expect(S.tabRunning[S.activeTabId]).toBe(false);
    S.refreshWorkingBar();
    expect(stopBtnDisplay()).toBe("none");
  });

  it("chat:error clears the errored tab's running mark (no stale Stop button)", () => {
    S.setInputText("review the whole project");
    S.sendMessage();
    const tabId = S.activeTabId;
    expect(S.tabRunning[tabId]).toBe(true);

    // The host reports a turn error (no originTabId ⇒ it belongs to the viewed tab).
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "chat:error", message: "boom", retryable: false },
    }));

    expect(S.tabRunning[tabId]).toBe(false); // cleared — the Stop button won't resurrect
    expect(stopBtnDisplay()).toBe("none");
  });
});