// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as fs from "fs";
import * as path from "path";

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

describe("ChatHtmlBuilder Layout & Sidebar Interactions", () => {
  const getRenderedHtml = (): string => {
    const mockWebview = {
      cspSource: "vscode-webview://test",
      asWebviewUri: vi.fn((uri: { toString: () => string }) => `uri://${uri.toString()}`),
    };
    return ChatHtmlBuilder.build(mockWebview as never, { path: "/ext" } as never);
  };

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

  describe("Sidebar Popup & Click Handlers", () => {
    beforeEach(() => {
      const html = getRenderedHtml();
      document.body.innerHTML = html;
      (window as unknown as { ChatState: Record<string, unknown> }).ChatState = {
        activeTabId: "tab-1",
        getTab: vi.fn(() => ({
          id: "tab-1",
          tokenCount: 42000,
          maxTokens: 128000,
          breakdown: { conversation: 60, mcpTools: 30, steering: 10 },
        })),
        escapeHtml: (str: string) => str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
      };
      const sidebarJsPath = path.resolve(__dirname, "../../../webview-assets/chat/chat-sidebar.js");
      const scriptCode = fs.readFileSync(sidebarJsPath, "utf-8");
      new Function(scriptCode)();
    });

    it("opens context details popup on #oc-sb-context click", () => {
      const contextEl = document.getElementById("oc-sb-context");
      const popup = document.getElementById("oc-sidebar-popup");
      const backdrop = document.getElementById("oc-popup-backdrop");
      const title = document.getElementById("oc-popup-title");
      const content = document.getElementById("oc-popup-content");

      expect(popup?.classList.contains("hidden")).toBe(true);
      contextEl?.click();

      expect(popup?.classList.contains("hidden")).toBe(false);
      expect(backdrop?.classList.contains("hidden")).toBe(false);
      expect(popup?.classList.contains("context-mode")).toBe(true);
      expect(title?.textContent).toBe("Context Details");
      expect(content?.textContent).toContain("Context Usage");
      expect(content?.textContent).toContain("33%");
      expect(content?.textContent).toContain("Conversation");
      expect(content?.textContent).toContain("60%");
      expect(content?.textContent).toContain("MCP tools");
      expect(content?.textContent).toContain("30%");
      expect(content?.textContent).toContain("Steering files");
      expect(content?.textContent).toContain("10%");
      expect(content?.textContent).not.toContain("4% Window Reserve");
      expect(content?.textContent).not.toContain("Governance");
    });

    it("displays fallback MCP tools percentage (~11% on 16K) when mcpTools is 0 but context is used", () => {
      const S = (window as unknown as { ChatState: Record<string, unknown> }).ChatState;
      S.getTab = vi.fn(() => ({
        id: "tab-1",
        tokenCount: 4000,
        maxTokens: 16384,
        breakdown: { conversation: 13, mcpTools: 0, steering: 11 },
      }));

      const contextEl = document.getElementById("oc-sb-context");
      const content = document.getElementById("oc-popup-content");
      contextEl?.click();

      expect(content?.textContent).toContain("Context Usage");
      expect(content?.textContent).toContain("24%");
      expect(content?.textContent).toContain("MCP tools");
      expect(content?.textContent).toContain("11%");
    });

    it("displays fallback MCP tools percentage when breakdown is null", () => {
      const S = (window as unknown as { ChatState: Record<string, unknown> }).ChatState;
      S.getTab = vi.fn(() => ({
        id: "tab-1",
        tokenCount: 4000,
        maxTokens: 16384,
        breakdown: null,
      }));

      const contextEl = document.getElementById("oc-sb-context");
      const content = document.getElementById("oc-popup-content");
      contextEl?.click();

      expect(content?.textContent).toContain("Context Usage");
      expect(content?.textContent).toContain("24%");
      expect(content?.textContent).toContain("MCP tools");
      expect(content?.textContent).toContain("11%");
    });

    it("opens MCP server details popup on .oc-mcp-item click", () => {
      const S = (window as unknown as { ChatState: { renderMcpServers: (srv: unknown[]) => void } }).ChatState;
      S.renderMcpServers([{ name: "code-intel", status: "connected" }]);

      const mcpItem = document.querySelector(".oc-mcp-item") as HTMLElement;
      expect(mcpItem).toBeTruthy();
      mcpItem.click();

      const popup = document.getElementById("oc-sidebar-popup");
      const title = document.getElementById("oc-popup-title");
      const content = document.getElementById("oc-popup-content");
      const closeBtn = document.getElementById("oc-popup-close");

      expect(popup?.classList.contains("hidden")).toBe(false);
      expect(popup?.classList.contains("mcp-mode")).toBe(true);
      expect(title?.textContent).toContain("MCP servers");
      expect(closeBtn?.textContent).toBe("esc");
      expect(content?.querySelector("#oc-mcp-search-input")).toBeTruthy();
      expect(content?.textContent).toContain("code-intel");
      expect(content?.textContent).toContain("Connected \u2713");
      expect(content?.textContent).toContain("disconnect space");
      const selRow = content?.querySelector(".oc-mcp-dialog-row.selected");
      expect(selRow).toBeTruthy();
      expect(selRow?.textContent).toContain("code-intel");
    });

    it("closes popup when close button, backdrop, or Escape key is pressed", () => {
      const contextEl = document.getElementById("oc-sb-context");
      const popup = document.getElementById("oc-sidebar-popup");
      const closeBtn = document.getElementById("oc-popup-close");
      const backdrop = document.getElementById("oc-popup-backdrop");

      contextEl?.click();
      expect(popup?.classList.contains("hidden")).toBe(false);
      backdrop?.click();
      expect(popup?.classList.contains("hidden")).toBe(true);

      contextEl?.click();
      expect(popup?.classList.contains("hidden")).toBe(false);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(popup?.classList.contains("hidden")).toBe(true);

      const S = (window as unknown as { ChatState: { renderMcpServers: (srv: unknown[]) => void } }).ChatState;
      S.renderMcpServers([{ name: "code-intel", status: "connected" }]);
      const mcpItem = document.querySelector(".oc-mcp-item") as HTMLElement;
      mcpItem?.click();
      expect(popup?.classList.contains("hidden")).toBe(false);
      closeBtn?.click();
      expect(popup?.classList.contains("hidden")).toBe(true);
    });

    it("defines S.showToast and displays message in context-toast", () => {
      const S = (window as unknown as { ChatState: { showToast: (msg: string, d?: number) => void } }).ChatState;
      expect(typeof S.showToast).toBe("function");

      const toast = document.getElementById("context-toast");
      const toastText = document.getElementById("toast-text");
      S.showToast("Test notification", 3000);

      expect(toast?.classList.contains("visible")).toBe(true);
      expect(toastText?.innerHTML).toBe("Test notification");
    });
  });
});
