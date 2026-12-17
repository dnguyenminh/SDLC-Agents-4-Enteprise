// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7.9 — the webview must RENDER the `eventType: "retry"`
 * stream chunk (the rate-limit cooldown notice) inside the transcript.
 *
 * Live evidence (session `d1f5e6c7`): the webview DROPPED `eventType:
 * "retry"` entirely, so a rate-limited turn looked FROZEN — 17+ silent
 * minutes with no visible feedback (the user reported "no response").
 */
import { describe, it, expect, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";

const STREAM_JS = fs.readFileSync(
  path.resolve(__dirname, "../../../webview-assets/chat/chat-stream.js"), "utf8");

/** Fresh ChatState stub + the real chat-stream.js eval'd against it. */
function loadStream() {
  const blocks: Array<Record<string, unknown>> = [];
  const S: Record<string, any> = {
    appendBlock: vi.fn((_tabId: string, entry: Record<string, unknown>) => { blocks.push(entry); }),
    getMessageTargetTabId: (msg: any) => msg.tabId || "t1",
    getTab: (id: string) => ({ id, live: null }),
    scrollIfAtBottom: vi.fn(),
    setWorking: vi.fn(),
    statusLabel: (_n: unknown, c: unknown) => String(c ?? ""),
  };
  (window as any).ChatState = S;
  (0, eval)(STREAM_JS);
  return { S, blocks };
}

const chunk = (eventType: string, content: string) => ({
  type: "chat:streamChunk", streamId: "s1", nodeId: "pi", eventType, content, tabId: "t1",
});

describe("SA4E-454 dot 8.7.9 — the retry cooldown is VISIBLE in the transcript", () => {
  it("renders a 429 wait notice (delay in seconds, attempt/max) for success=true", () => {
    const { S, blocks } = loadStream();
    S.handleStreamChunk(chunk("retry", JSON.stringify({
      attempt: 1, maxAttempts: 2, delayMs: 30000, error: "Rate limited (429)", success: true,
    })), "t1");
    expect(blocks).toHaveLength(1);
    expect(String(blocks[0]!.content)).toContain("⏳ Rate limited (429)");
    expect(String(blocks[0]!.content)).toContain("chờ 30s");
    expect(String(blocks[0]!.content)).toContain("lần 1/2");
  });

  it("renders a failure notice for success=false", () => {
    const { S, blocks } = loadStream();
    S.handleStreamChunk(chunk("retry", JSON.stringify({
      attempt: 2, maxAttempts: 2, delayMs: 30000, error: "Rate limited (429)", success: false,
    })), "t1");
    expect(String(blocks[0]!.content)).toContain("⛔ Rate limited (429)");
    expect(String(blocks[0]!.content)).toContain("thất bại");
  });

  it("ignores an unparseable retry payload without throwing", () => {
    const { S, blocks } = loadStream();
    expect(() => S.handleStreamChunk(chunk("retry", "not-json"), "t1")).not.toThrow();
    expect(blocks).toHaveLength(0);
  });
});