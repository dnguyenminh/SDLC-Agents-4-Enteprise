// @vitest-environment jsdom
/**
 * SA4E-454 m3 Bug #6 (webview) — the slash popup has a Commands section
 * with `/compact`, selectable like any other slash item (inserts the badge
 * the extension-side handler then intercepts).
 * SA4E-454 m3 Bug #5 (webview) — the context tooltip always shows the REAL
 * token numbers (`31,714 / 128,000 tokens`) next to the percentage
 * breakdown, not just bare percentages.
 */
import * as fs from "fs";
import * as path from "path";
import { describe, it, expect, beforeEach } from "vitest";
import { installChatDom, loadChatModules, CHAT_DIR } from "./chat-webview-harness";

type S = Record<string, any>;

/** Load the slash modules on top of the standard chat modules. */
function loadWithSlash(): S {
  const S = loadChatModules();
  const win = window as unknown as { eval: (src: string) => unknown };
  win.eval(fs.readFileSync(path.join(CHAT_DIR, "chat-slash.js"), "utf8"));
  win.eval(fs.readFileSync(path.join(CHAT_DIR, "chat-slash-ui.js"), "utf8"));
  return S;
}

/** Place the caret at the end of the input TEXT NODE (jsdom has no typing). */
function caretAtEnd(S: S, text: string): void {
  const input = S.inputEl as HTMLElement;
  input.textContent = text;
  const textNode = input.firstChild as Text;
  const range = document.createRange();
  range.setStart(textNode, text.length);
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  if (sel) sel.addRange(range);
}

describe("SA4E-454 m3 Bug #6 — slash popup exposes /compact (Commands section)", () => {
  beforeEach(() => { installChatDom(); });

  it("index.html declares the Commands section with a /compact item", () => {
    const html = fs.readFileSync(path.join(CHAT_DIR, "index.html"), "utf8");
    expect(html).toContain("Commands");
    expect(html).toMatch(/data-slash="\/compact"/);
    expect(html).toContain("Compact conversation context to free token budget");
  });

  /** The harness builds an empty #slash-popup — drop in the /compact item with
   *  the SAME markup as index.html (asserted verbatim in the test above). */
  function injectCompactItem(): void {
    const popup = document.getElementById("slash-popup") as HTMLElement;
    popup.innerHTML =
      '<div class="slash-section"><div class="slash-section-title">Commands</div>' +
      '<button type="button" class="slash-item" data-slash="/compact" role="option">' +
      '<span class="slash-icon">&#x1F5DC;</span><span class="slash-label">/compact</span>' +
      '<span class="slash-desc">Compact conversation context to free token budget</span>' +
      "</button></div>";
  }

  it("the /compact item is present in the popup", () => {
    loadWithSlash();
    injectCompactItem();
    const item = document.querySelector('.slash-item[data-slash="/compact"]') as HTMLElement;
    expect(item).toBeTruthy();
    expect(item.textContent).toContain("/compact");
  });

  it("selecting the /compact item inserts the badge (input text becomes /compact)", () => {
    const S = loadWithSlash();
    injectCompactItem();
    const item = document.querySelector('.slash-item[data-slash="/compact"]') as HTMLElement;
    caretAtEnd(S, "/");
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const badge = S.inputEl.querySelector(".slash-badge");
    expect(badge).toBeTruthy();
    expect(badge.getAttribute("data-value")).toBe("/compact");
    // getInputText turns the badge back into plain text → the extension sees "/compact"
    expect(S.getInputText().trim()).toBe("/compact");
  });
});

describe("SA4E-454 m3 Bug #5 — context tooltip shows real token numbers", () => {
  beforeEach(() => { installChatDom(); });

  it("updateContextIcon renders `31,714 / 128,000 tokens` alongside the breakdown", () => {
    const S = loadChatModules();
    S.updateContextIcon(31714, 128000, { conversation: 20, mcpTools: 3, steering: 2 });
    const tooltip = document.getElementById("context-tooltip") as HTMLElement;
    expect(tooltip.innerHTML).toContain("31,714 / 128,000 tokens");
    expect(tooltip.innerHTML).toContain("25%"); // header percentage
    expect(tooltip.innerHTML).toContain("Conversation");
  });

  it("without a breakdown the tooltip still shows the raw token line", () => {
    const S = loadChatModules();
    S.updateContextIcon(31714, 128000, undefined);
    const tooltip = document.getElementById("context-tooltip") as HTMLElement;
    expect(tooltip.textContent).toContain("31,714 / 128,000 tokens (25%)");
  });
});
