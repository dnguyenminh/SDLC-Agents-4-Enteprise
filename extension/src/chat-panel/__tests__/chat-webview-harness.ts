/**
 * Shared jsdom harness for the webview-assets/chat module tests: builds the
 * DOM the chat modules look up at load time and loads the real module files
 * in ChatHtmlBuilder order via window.eval (same pattern as
 * chat-block-order.test.ts).
 */
import * as fs from "fs";
import * as path from "path";

export const CHAT_DIR = path.resolve(__dirname, "../../../webview-assets/chat");

/** The chat modules under test, in ChatHtmlBuilder load order. */
export const CHAT_MODULES = [
  "chat-core.js",
  "chat-tabroute.js",
  "chat-context-usage.js",
  "chat-tabs.js",
  "chat-tabs-ui.js",
  "chat-input.js",
  "chat-attachments.js",
  "chat-toolbar.js",
  // SA4E-454 dot 8 Muc 5: Model Picker popup loads BEFORE chat-model.js
  // (ChatHtmlBuilder order) so #model-btn opens the popup, not the dropdown.
  "model-picker-popup.js",
  "chat-model.js",
  "chat-inbox.js",
  "chat-send.js",
  "chat-messages.js",
  "chat-render.js",
  "chat-render-tool.js",
  "chat-chips.js",
  "chat-pipeline.js",
  "chat-tabsync.js",
];

/** Element ids the chat modules look up at load time. */
export const ELEMENT_IDS = [
  "chat-messages", "chat-input", "send-btn", "status-indicator", "welcome-state",
  "working-bar", "working-text", "cancel-btn", "follow-btn", "approve-btn",
  "reject-btn", "stop-btn", "ctx-btn", "attach-btn", "model-btn", "model-label",
  "model-dropdown", "context-menu", "autopilot-toggle", "input-context-chips",
  "tab-bar", "tab-add-btn", "tab-archived-btn", "context-usage-icon", "context-tooltip",
  "context-full-warning", "full-new-tab", "context-toast", "toast-text",
  "toast-dismiss", "input-attachments", "steering-section", "steering-header",
  "steering-list", "steering-count", "slash-popup", "slash-agents-list",
  "slash-steering-list", "slash-skills-list",
  // SA4E-454 1C:
  "context-notice", "context-notice-content", "context-notice-dismiss",
];

/** Build the DOM the chat modules expect (tab bar owns the "+" button). */
export function installChatDom(): void {
  document.body.innerHTML = "";
  for (const id of ELEMENT_IDS) {
    const el = document.createElement("div");
    el.id = id;
    document.body.appendChild(el);
  }
  const tabBar = document.getElementById("tab-bar") as HTMLElement;
  tabBar.appendChild(document.getElementById("tab-add-btn") as HTMLElement);
  // SA4E-454 dot 8: the archived-tabs quick-view button lives in the tab bar.
  const archivedBtn = document.getElementById("tab-archived-btn") as HTMLElement;
  archivedBtn.innerHTML = '<span class="tab-archived-count">0</span>';
  tabBar.appendChild(archivedBtn);
  const inputWrapper = document.createElement("div");
  inputWrapper.className = "input-wrapper";
  document.body.appendChild(inputWrapper);
  // The gauge icon owns the SVG arc the updater writes to.
  (document.getElementById("context-usage-icon") as HTMLElement).innerHTML =
    '<svg viewBox="0 0 20 20"><circle class="arc-bg" cx="10" cy="10" r="8" />' +
    '<circle class="arc-progress safe" cx="10" cy="10" r="8" /></svg>';
}

/**
 * Load the real chat modules into the jsdom window. `posted` (optional)
 * captures every vscode.postMessage payload.
 */
export function loadChatModules(posted?: Array<unknown>): Record<string, any> {
  const win = window as unknown as Window & {
    acquireVsCodeApi: () => unknown;
    crypto: Crypto & { randomUUID?: () => string };
    eval: (src: string) => unknown;
  };
  win.acquireVsCodeApi = () => ({
    postMessage: (m: unknown) => { posted?.push(m); },
    getState: () => undefined,
    setState: () => undefined,
  });
  if (!win.crypto.randomUUID) {
    let n = 0;
    win.crypto.randomUUID = () => `uuid-${++n}`;
  }
  for (const file of CHAT_MODULES) {
    win.eval(fs.readFileSync(path.join(CHAT_DIR, file), "utf8"));
  }
  return (window as unknown as { ChatState: Record<string, any> }).ChatState;
}

/** Let requestAnimationFrame-batched renders run. */
export function flushChatFrames(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 60));
}
