/**
 * @vitest-environment jsdom
 * SA4E-482 — Webview UI tests for chat-turn-steer.js and chat-queue.js (SEC-08, OI-01).
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { CHAT_DIR, installChatDom, loadChatModules } from "./chat-webview-harness";

function installQueueAndSteerDom(): void {
  installChatDom();
  const panel = document.createElement("section");
  panel.id = "queue-panel";
  panel.className = "queue-panel hidden";
  panel.innerHTML =
    '<div class="queue-header">' +
    '<button type="button" id="queue-toggle"><span id="queue-chevron"></span><span id="queue-count">Queue (0)</span></button>' +
    '<span id="queue-status-pill"></span><span id="queue-inline-notice" class="hidden"></span>' +
    '<button type="button" id="queue-resume-btn" class="hidden">Resume</button>' +
    '<button type="button" id="queue-clear-btn">Clear</button>' +
    '</div><div id="queue-paused-banner" class="hidden"></div><div id="queue-list"></div>';
  document.body.appendChild(panel);
  for (const id of ["steer-btn", "queue-btn"]) {
    const b = document.createElement("button");
    b.id = id;
    b.className = "hidden";
    document.body.appendChild(b);
  }
}

function loadWithSteerQueue(posted: unknown[]) {
  const S = loadChatModules(posted);
  const win = window as unknown as { eval: (src: string) => void };
  win.eval(fs.readFileSync(path.join(CHAT_DIR, "chat-turn-steer.js"), "utf8"));
  win.eval(fs.readFileSync(path.join(CHAT_DIR, "chat-queue.js"), "utf8"));
  return S;
}

describe("SA4E-482 Webview UI (SEC-08, OI-01)", () => {
  let posted: any[];
  let S: Record<string, any>;

  beforeEach(() => {
    posted = [];
    installQueueAndSteerDom();
    S = loadWithSteerQueue(posted);
    S.tabs = [{ id: "tab-1", name: "Main", messages: [] }, { id: "tab-2", name: "Other", messages: [] }];
    S.activeTabId = "tab-1";
    S.tabRunning = { "tab-1": false, "tab-2": false };
    S.pastedAttachments = [];
    S.contextItems = [];
  });

  it("contains zero innerHTML usage in chat-turn-steer.js and chat-queue.js (SEC-08)", () => {
    const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    const steerSrc = stripComments(fs.readFileSync(path.join(CHAT_DIR, "chat-turn-steer.js"), "utf8"));
    const queueSrc = stripComments(fs.readFileSync(path.join(CHAT_DIR, "chat-queue.js"), "utf8"));
    expect(steerSrc).not.toContain("innerHTML");
    expect(queueSrc).not.toContain("innerHTML");
  });

  it("toggles composer Send vs Steer+Queue when tabRunning changes", () => {
    S.updateComposerMode();
    expect(document.getElementById("send-btn")!.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("steer-btn")!.classList.contains("hidden")).toBe(true);
    expect(document.getElementById("queue-btn")!.classList.contains("hidden")).toBe(true);

    S.tabRunning["tab-1"] = true;
    S.updateComposerMode();
    expect(document.getElementById("send-btn")!.classList.contains("hidden")).toBe(true);
    expect(document.getElementById("steer-btn")!.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("queue-btn")!.classList.contains("hidden")).toBe(false);
  });

  it("routes steer lifecycle badges safely and prevents XSS (SEC-08, OI-01)", () => {
    S.tabRunning["tab-1"] = true;
    S.getInputText = () => '<img src=x onerror=alert(1)>';
    S.sendSteerMessage();

    const msg = posted.find((m) => m.type === "chat:steerMessage");
    expect(msg).toBeTruthy();
    const bubble = document.querySelector(".oc-steer-msg")!;
    expect(bubble.querySelector("img")).toBeNull();
    expect(bubble.querySelector(".steer-body")!.textContent).toBe("<img src=x onerror=alert(1)>");

    S.handleSteerStatus({ tabId: "tab-1", steerId: msg.steerId, status: "injected" });
    expect(bubble.querySelector(".steer-badge")!.textContent).toBe("Injected into turn");

    S.handleSteerStatus({ tabId: "tab-1", steerId: msg.steerId, status: "moved_to_queue" });
    expect(bubble.querySelector(".steer-badge")!.textContent).toBe("Moved to queue");

    S.handleSteerStatus({ tabId: "tab-1", steerId: msg.steerId, status: "not_injected", reason: "limit" });
    expect(bubble.querySelector(".steer-retry-queue-btn")).not.toBeNull();
  });

  it("renders queue items safely without XSS and isolates per tab", () => {
    S.handleQueueState({
      tabId: "tab-1",
      status: "paused",
      pauseReason: "stopped",
      items: [
        { id: "q1", tabId: "tab-1", text: '<script>alert(1)</script>', status: "paused", source: "steer_fallback", enqueuedAt: "" },
      ],
      errorMessage: 'bad "attr" <img src=x>',
    });
    const panel = document.getElementById("queue-panel")!;
    expect(panel.classList.contains("hidden")).toBe(false);
    expect(panel.querySelector("script")).toBeNull();
    expect(panel.querySelector("img")).toBeNull();
    expect(panel.querySelector(".queue-summary")!.textContent).toBe("<script>alert(1)</script>");
    expect(document.getElementById("queue-paused-banner")!.classList.contains("hidden")).toBe(false);

    // Switching to empty tab hides the panel.
    S.activeTabId = "tab-2";
    S.renderQueuePanel("tab-2");
    expect(panel.classList.contains("hidden")).toBe(true);
  });
});
