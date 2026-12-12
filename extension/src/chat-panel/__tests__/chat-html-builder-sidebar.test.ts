// @vitest-environment jsdom
/**
 * ChatHtmlBuilder — the SIDEBAR popup behaviour of the SDLC Chat webview.
 *
 * (Split out of `chat-html-builder.test.ts` — that file crossed the 200-line
 * standard in the PHẦN 14 fix; the layout contract and the popup behaviour
 * are two concerns.)
 */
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

/** The built webview HTML (mocked webview + extension uri). */
function getRenderedHtml(): string {
  const mockWebview = {
    cspSource: "vscode-webview://test",
    asWebviewUri: vi.fn((uri: { toString: () => string }) => `uri://${uri.toString()}`),
  };
  return ChatHtmlBuilder.build(mockWebview as never, { path: "/ext" } as never);
}

/** The context popup must show the token breakdown (conversation/MCP/steering). */
function expectContextDetails(content: HTMLElement | null): void {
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
}

/** The MCP popup must list the server, its state and the selected row. */
function expectMcpDetails(content: HTMLElement | null): void {
  expect(content?.querySelector("#oc-mcp-search-input")).toBeTruthy();
  expect(content?.textContent).toContain("code-intel");
  expect(content?.textContent).toContain("Connected");
  expect(content?.textContent).toContain("disconnect space");
  expect(content?.querySelector(".oc-mcp-dialog-row.selected")).toBeTruthy();
}

/** Render the MCP server list + open its popup (the row must be highlighted). */
function openMcpPopup(): HTMLElement | null {
  const S = (window as unknown as { ChatState: { renderMcpServers: (srv: unknown[]) => void } }).ChatState;
  S.renderMcpServers([{ name: "code-intel", status: "connected" }]);
  const mcpItem = document.querySelector(".oc-mcp-item") as HTMLElement;
  mcpItem?.click();
  return document.getElementById("oc-sidebar-popup");
}

describe("ChatHtmlBuilder — sidebar popup & click handlers", () => {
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
      escapeHtml: (str: string) => str.replace(/&/g, "&").replace(/</g, "<").replace(/>/g, ">"),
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
    expectContextDetails(content);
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
    const popup = openMcpPopup();
    const title = document.getElementById("oc-popup-title");
    const content = document.getElementById("oc-popup-content");
    const closeBtn = document.getElementById("oc-popup-close");

    expect(popup?.classList.contains("hidden")).toBe(false);
    expect(popup?.classList.contains("mcp-mode")).toBe(true);
    expect(title?.textContent).toContain("MCP servers");
    expect(closeBtn?.textContent).toBe("esc");
    expectMcpDetails(content);
  });

  it("closes popup when close button, backdrop, or Escape key is pressed", () => {
    const contextEl = document.getElementById("oc-sb-context");
    const popup = document.getElementById("oc-sidebar-popup");
    const backdrop = document.getElementById("oc-popup-backdrop");
    const closeBtn = document.getElementById("oc-popup-close");

    contextEl?.click();
    expect(popup?.classList.contains("hidden")).toBe(false);
    backdrop?.click();
    expect(popup?.classList.contains("hidden")).toBe(true);

    contextEl?.click();
    expect(popup?.classList.contains("hidden")).toBe(false);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(popup?.classList.contains("hidden")).toBe(true);

    openMcpPopup();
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
