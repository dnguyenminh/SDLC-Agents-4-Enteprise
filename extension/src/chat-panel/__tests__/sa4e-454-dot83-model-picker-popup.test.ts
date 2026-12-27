// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.3 Muc 3 — the Model Picker popup (jsdom): groups by provider
 * LABEL, composite keys (profileId, providerId, id) survive duplicate model
 * ids across providers, the pick posts providerId/profileId, and Ctrl+A
 * ("Connect Integration") posts chat:openSettings.
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const CHAT_DIR = path.resolve(__dirname, "../../../webview-assets/chat");

function bootPopup(posted: unknown[]): any {
  (window as any).acquireVsCodeApi = () => ({
    postMessage: (m: unknown) => posted.push(m),
    getState: () => undefined, setState: () => undefined,
  });
  (window as any).ChatState = { vscode: undefined, currentProvider: "nvidia" };
  (window as any).ChatState.vscode = (window as any).acquireVsCodeApi();
  const src = fs.readFileSync(path.join(CHAT_DIR, "model-picker-popup.js"), "utf8");
  (0, eval)(src);
  return (window as any).ChatState.modelPicker;
}

describe("SA4E-454 dot 8.3 Muc 3 — popup groups + composite keys + Ctrl+A", () => {
  beforeEach(() => {
    // Each test boots a FRESH module eval — stale popups/recent state must go.
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  const THREE_MODELS = [
    { id: "auto", name: "Auto", provider: "Nvidia", providerId: "nvidia", profileId: "nv" },
    { id: "auto", name: "Auto", provider: "LM Studio", providerId: "lmstudio", profileId: "lm" },
    { id: "qwen3", name: "Qwen3", provider: "OpenRouter", providerId: "openrouter", profileId: "or" },
  ];

  it("renders 3 provider groups by LABEL", () => {
    const posted: unknown[] = [];
    const picker = bootPopup(posted);
    picker.createPopup();
    picker.setModels(THREE_MODELS);
    picker.open(document.body);
    const doc = document.querySelector(".model-picker-dialog") as HTMLElement;
    const heads = Array.from(doc.querySelectorAll(".model-group h5")).map((h) => h.textContent);
    expect(heads).toContain("Nvidia");
    expect(heads).toContain("LM Studio");
    expect(heads).toContain("OpenRouter");
    expect(doc.querySelectorAll(".model-item")).toHaveLength(3);
  });

  it("dup model ids keep distinct composite keys — click resolves the RIGHT provider", () => {
    const posted: unknown[] = [];
    const picker = bootPopup(posted);
    picker.createPopup();
    picker.setModels(THREE_MODELS);
    picker.open(document.body);
    const doc = document.querySelector(".model-picker-dialog") as HTMLElement;
    const second = doc.querySelectorAll(".model-item")[1] as HTMLElement;
    expect(second.dataset.modelId).toBe("auto");
    expect(second.dataset.providerId).toBe("lmstudio");
    second.click();
    const pick = posted.find((m: any) => m.type === "chat:setModel");
    expect(pick).toMatchObject({ model: "auto", providerId: "lmstudio", profileId: "lm", explicit: true });
    expect((window as any).ChatState.currentProvider).toBe("lmstudio");
  });

  it("Ctrl+A posts chat:openSettings (Connect Integration)", () => {
    const posted: unknown[] = [];
    const picker = bootPopup(posted);
    picker.createPopup();
    picker.open(document.body);
    const dialog = document.querySelector(".model-picker-dialog") as HTMLElement;
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
    expect(posted).toContainEqual({ type: "chat:openSettings" });
  });
});
