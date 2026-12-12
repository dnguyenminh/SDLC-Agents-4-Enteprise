// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";

vi.mock("vscode", () => ({
  Uri: {
    joinPath: vi.fn((base: { path: string }, ...segments: string[]) => ({
      toString: () => `${base.path}/${segments.join("/")}`,
    })),
  },
}));

vi.mock("../../mcp-server-manager", () => ({
  getNonce: vi.fn(() => "test-nonce-123"),
}));

import { ChatHtmlBuilder } from "../ChatHtmlBuilder";

/** The built webview HTML (mocked webview + extension uri). */
export function getRenderedHtml(): string {
  const mockWebview = {
    cspSource: "vscode-webview://test",
    asWebviewUri: vi.fn((uri: { toString: () => string }) => `uri://${uri.toString()}`),
  };
  return ChatHtmlBuilder.build(mockWebview as never, { path: "/ext" } as never);
}

describe("ChatHtmlBuilder — layout của webview SDLC Chat", () => {
  it("contains all root and sidebar structural elements", () => {
    const html = getRenderedHtml();
    expect(html).toContain('<div id="chat-root">');
    expect(html).toContain('<div id="chat-header">');
    expect(html).toContain('<div id="tab-bar"');
    expect(html).toContain('<div id="chat-body">');
    expect(html).toContain('<div id="chat-main">');
    expect(html).toContain('<div id="oc-sidebar">');
    expect(html).toContain('id="oc-sb-session"');
    expect(html).toContain('id="oc-ctx-tokens"');
  });

  it("contains sidebar popup and backdrop modal elements", () => {
    const html = getRenderedHtml();
    expect(html).toContain('id="oc-sidebar-popup"');
    expect(html).toContain('class="oc-popup hidden"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('id="oc-popup-title"');
    expect(html).toContain('id="oc-popup-close"');
    expect(html).toContain('id="oc-popup-content"');
    expect(html).toContain('id="oc-popup-backdrop"');
    expect(html).toContain('class="oc-popup-backdrop hidden"');
  });

  it("preserves correct DOM hierarchy for chat-body and sidebar popup", () => {
    const html = getRenderedHtml();
    const chatBodyIdx = html.indexOf('id="chat-body"');
    const sidebarIdx = html.indexOf('id="oc-sidebar"');
    const popupIdx = html.indexOf('id="oc-sidebar-popup"');
    const backdropIdx = html.indexOf('id="oc-popup-backdrop"');

    expect(sidebarIdx).toBeGreaterThan(chatBodyIdx);
    expect(popupIdx).toBeGreaterThan(sidebarIdx);
    expect(backdropIdx).toBeGreaterThan(popupIdx);
  });

  /**
   * SA4E-445 (PHẦN 14) — REGRESSION: the chat scripts MUST run AFTER the body
   * is parsed. A classic <script> inside the <head> executes BEFORE the body
   * elements exist ⇒ `getElementById("chat-messages")` is null ⇒ the panel
   * loses its tab bar and the "+" button (the whole panel is dead).
   */
  it("loads every chat script AFTER the body elements they query", () => {
    const html = getRenderedHtml();
    const bodyIdx = html.indexOf("<body>");
    const firstScriptIdx = html.indexOf("<script");
    const messagesIdx = html.indexOf('id="chat-messages"');
    const tabBarIdx = html.indexOf('id="tab-bar"');
    const tabAddBtnIdx = html.indexOf('id="tab-add-btn"');

    expect(bodyIdx).toBeGreaterThan(-1);
    expect(firstScriptIdx).toBeGreaterThan(bodyIdx);
    expect(firstScriptIdx).toBeGreaterThan(messagesIdx);
    expect(firstScriptIdx).toBeGreaterThan(tabBarIdx);
    expect(firstScriptIdx).toBeGreaterThan(tabAddBtnIdx);
  });
});
