// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7.12 — auto-resume a coordinator whose turn DIED (timeout /
 * 429) while its workers kept running.
 *
 * Live evidence (session `d1f5e6c7`): the coordinator failed at 18:30 with
 * "Request timed out."; the workers' full replies landed 18:48 → 19:19 and
 * the tab FROZE — nobody synthesized the findings. When a worker's full reply
 * hydrates into a coordinator whose latest REAL entry is that error, the last
 * user prompt is resent (bounded 3/tab, active tab only).
 */
import { describe, it, expect, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";

const PEER_ACTIVITY_JS = fs.readFileSync(
  path.resolve(__dirname, "../../../webview-assets/chat/chat-peer-activity.js"), "utf8");

/** Fresh ChatState stub + the real chat-peer-activity.js eval'd against it. */
function loadPeerActivity(tab: Record<string, any>) {
  // The module WRAPS S.appendBlock at load time (flushPending hook), so the
  // assertions must go through the ORIGINAL mock captured before the eval.
  const appendMock = vi.fn();
  const S: Record<string, any> = {
    appendBlock: appendMock,
    getTab: (id: string) => (id === tab.id ? tab : undefined),
    activeTabId: tab.id,
    showMessages: vi.fn(),
    renderEntry: vi.fn(),
    scrollIfAtBottom: vi.fn(),
    saveStateToDisk: vi.fn(),
    setInputText: vi.fn(),
    sendMessage: vi.fn(),
  };
  (window as any).ChatState = S;
  (0, eval)(PEER_ACTIVITY_JS);
  return { S, appendMock };
}

const hydrate = (workerTabId: string) => ({
  type: "chat:peerReplyHydrated", parentTabId: "root", workerTabId, text: "worker findings",
});

const DEAD_TAB = () => ({
  id: "root",
  messages: [
    { role: "user", content: "phối hợp team review workspace và tìm lỗi nhé" },
    { role: "tool", text: "peer_spawn_parallel" },
    { role: "error", content: "Request timed out.", timestamp: "2026-12-17T18:30:39.927Z" },
    { role: "agent-link", text: "⚡ sa-agent → …" },
    { role: "peer-reply-hydrated", text: "worker 1 findings", timestamp: "2026-12-17T18:59:04.802Z" },
  ],
});

describe("SA4E-454 dot 8.7.12 — auto-resume after a worker reply lands on a dead coordinator", () => {
  it("resends the last user prompt and posts the notice (turn died, only cards after the error)", () => {
    const tab = DEAD_TAB();
    const { S, appendMock } = loadPeerActivity(tab);
    S.handlePeerReplyHydrated(hydrate("w9"));
    expect(tab.autoResumeCount).toBe(1);
    expect(tab.autoResumeAfterError).toBe("2026-12-17T18:30:39.927Z");
    expect(S.sendMessage).toHaveBeenCalledTimes(1);
    const notice = appendMock.mock.calls[appendMock.mock.calls.length - 1][1]; // the LAST append is the notice
    expect(String(notice.content)).toContain("tự động tiếp tục (lần 1/3)");
  });

  it("does NOT resume twice for the SAME error", () => {
    const tab = DEAD_TAB();
    const { S } = loadPeerActivity(tab);
    S.handlePeerReplyHydrated(hydrate("w9"));
    S.handlePeerReplyHydrated(hydrate("w10"));
    expect(S.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("stops resuming after 3 auto-resumes", () => {
    const tab = DEAD_TAB();
    const { S } = loadPeerActivity(tab);
    S.handlePeerReplyHydrated(hydrate("w1"));
    // a NEW error lands (the resumed turn died too) → second resume
    tab.messages.push({ role: "error", content: "Request timed out.", timestamp: "t2" });
    S.handlePeerReplyHydrated(hydrate("w2"));
    tab.messages.push({ role: "error", content: "Request timed out.", timestamp: "t3" });
    S.handlePeerReplyHydrated(hydrate("w3"));
    tab.messages.push({ role: "error", content: "Request timed out.", timestamp: "t4" });
    S.handlePeerReplyHydrated(hydrate("w4"));
    expect(tab.autoResumeCount).toBe(3);
    expect(S.sendMessage).toHaveBeenCalledTimes(3);
  });

  it("does NOT resume when the last real entry is a live turn (tool/thinking), not an error", () => {
    const tab = DEAD_TAB();
    tab.messages.push({ role: "tool", text: "read_code_block …" });
    const { S } = loadPeerActivity(tab);
    S.handlePeerReplyHydrated(hydrate("w9"));
    expect(S.sendMessage).not.toHaveBeenCalled();
  });

  it("does NOT resume a BACKGROUND coordinator (only the active tab)", () => {
    const tab = DEAD_TAB();
    const { S } = loadPeerActivity(tab);
    S.activeTabId = "another-tab";
    S.handlePeerReplyHydrated(hydrate("w9"));
    expect(S.sendMessage).not.toHaveBeenCalled();
    expect(tab.autoResumeCount).toBeUndefined();
  });
});