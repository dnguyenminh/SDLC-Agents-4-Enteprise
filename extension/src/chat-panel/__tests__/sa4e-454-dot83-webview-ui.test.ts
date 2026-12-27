// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.3.1 — the webview UI regressions (jsdom, real modules):
 *  - Edit Provider Modal: selecting a provider no longer throws ReferenceError;
 *    an Edit with a saved key keeps the input EMPTY (no "●") and Save sends the
 *    EXISTING profile id + apiKey undefined; a new profile gets a slug id.
 *  - Provider Table: the registry label ("Nvidia") is shown, escapeHtml really
 *    escapes (<script> → &lt;script&gt;).
 *  - Model Picker Popup: 3 provider groups + composite-key click + Ctrl+A.
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { providerModalHtml, providerMetaScript } from "../../panels/settings/settings-panel-html";

const SETTINGS_DIR = path.resolve(__dirname, "../../../webview-assets/settings");

/** Eval a webview JS file against the current jsdom window. */
function evalJs(file: string): void {
  const src = fs.readFileSync(path.join(SETTINGS_DIR, file), "utf8");
  (0, eval)(src);
}

/** Set window.__providerMeta from the host-injected providerMetaScript(). */
function installProviderMeta(): void {
  const script = providerMetaScript("nonce-1");
  const inner = script.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
  (0, eval)(inner);
}

function boot(posted: unknown[]): any {
  (window as any).acquireVsCodeApi = () => ({
    postMessage: (m: unknown) => posted.push(m), getState: () => undefined, setState: () => undefined,
  });
  (window as any).__vscodeApi = (window as any).acquireVsCodeApi();
  (window as any).SettingsShared = {};
  installProviderMeta();
}

function modalInputs(): Record<string, HTMLInputElement> {
  const q = (sel: string) => document.querySelector(sel) as HTMLInputElement;
  return {
    provider: q("#provider-form-provider"), apiKey: q("#provider-form-api-key"),
    baseUrl: q("#provider-form-base-url"), model: q("#provider-form-model"),
    useDefault: q("#provider-form-use-default-url"),
  };
}

describe("SA4E-454 dot 8.3.1 — Edit Provider Modal (real edit-provider-modal.js)", () => {
  let posted: unknown[];
  beforeEach(() => {
    posted = [];
    document.body.innerHTML = providerModalHtml();
    boot(posted);
    evalJs("edit-provider-modal.js");
  });

  it("selecting nvidia does NOT throw ReferenceError + posts getProviderModels", () => {
    const { provider } = modalInputs();
    provider.value = "nvidia";
    expect(() => provider.dispatchEvent(new Event("change", { bubbles: true }))).not.toThrow();
    expect(posted.some((m: any) => m.type === "getProviderModels" && m.provider === "nvidia")).toBe(true);
  });

  it("Edit with a saved key → input EMPTY (no ●), Save sends existing id + apiKey undefined", () => {
    const SS = (window as any).SettingsShared;
    SS.editProviderModal.showForEdit("nv-prof", { providerId: "nvidia", apiKey: "saved-secret", baseUrl: "", model: "nvidia/x" });
    const { apiKey, model } = modalInputs();
    expect(apiKey.value).toBe(""); // NEVER the "●" dots
    expect(apiKey.dataset.hasKey).toBe("true");
    expect(apiKey.placeholder).toContain("leave blank to keep");
    model.value = "nvidia/x";
    document.querySelector("#provider-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const save = posted.find((m: any) => m.type === "saveProfile") as any;
    expect(save.payload.id).toBe("nv-prof"); // edits the RIGHT row
    expect(save.payload.apiKey).toBeUndefined(); // blank key keeps the saved secret
  });

  it("Add new model nvidia/nemotron-3-ultra-550b-a55b → slug id matching /^[a-z0-9-]+$/", () => {
    const SS = (window as any).SettingsShared;
    SS.editProviderModal.showForAdd();
    const { provider, apiKey, model } = modalInputs();
    provider.value = "nvidia";
    provider.dispatchEvent(new Event("change", { bubbles: true }));
    apiKey.value = "nv-key";
    model.value = "nvidia/nemotron-3-ultra-550b-a55b";
    document.querySelector("#provider-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const save = posted.find((m: any) => m.type === "saveProfile") as any;
    expect(save.payload.id).toMatch(/^[a-z0-9-]+$/);
    expect(save.payload.apiKey).toBe("nv-key");
  });
});

describe("SA4E-454 dot 8.3.1 — Provider Table (real provider-table.js)", () => {
  let posted: unknown[];
  beforeEach(() => {
    posted = [];
    document.body.innerHTML =
      '<div id="provider-table-root"></div><button id="add-profile-btn"></button><button id="save-all-btn"></button>';
    boot(posted);
    evalJs("provider-table.js");
  });

  it("shows the registry label 'Nvidia' (not the raw id) + escapeHtml really escapes", () => {
    const SS = (window as any).SettingsShared;
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "profiles", profiles: [{ profileId: "nv", label: "Nvidia custom", provider: "nvidia", model: "nvidia/x", useDefaultUrl: true, lastTestStatus: "connected", hasApiKey: true }], activeProfileId: "nv" },
    }));
    const html = (document.getElementById("provider-table-root") as HTMLElement).innerHTML;
    expect(html).toContain("Nvidia"); // registry label, not lowercase "nvidia"
    expect(SS.providerTable.escapeHtml("<script>")).toBe("&lt;script&gt;");
    expect(SS.providerTable.escapeHtml("a & b")).toBe("a &amp; b");
    expect(SS.providerTable.escapeHtml(null as any)).toBe("");
  });
});

describe("SA4E-454 dot 8.3.1 — Model Picker Popup (real model-picker-popup.js)", () => {
  let posted: unknown[];
  beforeEach(() => {
    posted = [];
    document.body.innerHTML = "";
    (window as any).acquireVsCodeApi = () => ({
      postMessage: (m: unknown) => posted.push(m), getState: () => undefined, setState: () => undefined,
    });
    (window as any).ChatState = { vscode: (window as any).acquireVsCodeApi(), currentProvider: "nvidia" };
    const src = fs.readFileSync(path.resolve(__dirname, "../../../webview-assets/chat/model-picker-popup.js"), "utf8");
    (0, eval)(src);
    (window as any).ChatState.modelPicker.createPopup();
  });

  it("3 provider groups + composite-key click posts providerId/profileId + Ctrl+A posts openSettings", () => {
    const picker = (window as any).ChatState.modelPicker;
    picker.setModels([
      { id: "qwen3", name: "Qwen3", provider: "Nvidia", providerId: "nvidia", profileId: "nv" },
      { id: "qwen3", name: "Qwen3", provider: "LM Studio", providerId: "lmstudio", profileId: "lm" },
      { id: "qwen3", name: "Qwen3", provider: "OpenRouter", providerId: "openrouter", profileId: "or" },
    ]);
    picker.open(document.body);
    const doc = document.querySelector(".model-picker-dialog") as HTMLElement;
    const heads = Array.from(doc.querySelectorAll(".model-group h5")).map((h) => h.textContent);
    expect(heads).toEqual(expect.arrayContaining(["Nvidia", "LM Studio", "OpenRouter"]));
    // click the SECOND "qwen3" (LM Studio) — the composite key resolves it
    const second = doc.querySelectorAll(".model-item")[1] as HTMLElement;
    second.click();
    expect(posted).toContainEqual({ type: "chat:setModel", model: "qwen3", providerId: "lmstudio", profileId: "lm", explicit: true });
    // Ctrl+A → openSettings (re-open first — the click above closed the popup)
    posted.length = 0;
    picker.open(document.body);
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
    expect(posted).toContainEqual({ type: "chat:openSettings" });
  });
});
