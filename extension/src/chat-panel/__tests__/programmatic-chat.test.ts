import { describe, it, expect, vi, afterEach } from "vitest";
import type { ChatExtToWebviewMessage, ChatWebviewToExtMessage } from "../message-protocol";
import {
  runProgrammaticChatPrompt,
  type ProgrammaticChatDeps,
} from "../chat-panel-provider/programmatic-chat";
import { collectChatDiagnostics } from "../chat-panel-provider/chat-diagnostics";

function createTestHarness(overrides: Partial<ProgrammaticChatDeps> = {}) {
  const listeners = new Set<(msg: ChatExtToWebviewMessage) => void>();
  const routed: ChatWebviewToExtMessage[] = [];
  const disposeSpy = vi.fn();
  const focusSpy = vi.fn().mockResolvedValue(undefined);
  const emit = (msg: ChatExtToWebviewMessage) => { for (const l of [...listeners]) l(msg); };
  const deps: ProgrammaticChatDeps = {
    focusView: focusSpy,
    onEngineMessage: (listener) => {
      listeners.add(listener);
      return { dispose: () => { disposeSpy(); listeners.delete(listener); } };
    },
    routeMessage: (msg) => { routed.push(msg); },
    resolveTabId: (requested) => requested?.trim() || "tab-active-1",
    getEnginePin: vi.fn().mockResolvedValue({ sessionId: "sess-1", runId: "run-1" }),
    getContextUsage: vi.fn().mockReturnValue({ tabId: "tab-active-1", maxTokens: 16384 }),
    ...overrides,
  };
  return { deps, emit, routed, listeners, disposeSpy, focusSpy };
}

function emitTurnSequence(h: ReturnType<typeof createTestHarness>) {
  queueMicrotask(() => {
    h.emit({ type: "chat:streamChunk", streamId: "s-other", nodeId: "pi", eventType: "token", content: "WRONG TAB", timestamp: "2026-01-01T00:00:00Z", originTabId: "tab-other" });
    h.emit({ type: "chat:toolCall", toolCall: { id: "tc-1", name: "read_file", status: "running" }, originTabId: "tab-1" });
    h.emit({ type: "chat:toolCallUpdate", id: "tc-1", status: "completed", originTabId: "tab-1" });
    h.emit({ type: "chat:streamChunk", streamId: "s-1", nodeId: "pi", eventType: "thinking", content: "internal thought", timestamp: "2026-01-01T00:00:01Z", originTabId: "tab-1" });
    h.emit({ type: "chat:streamChunk", streamId: "s-1", nodeId: "pi", eventType: "token", content: "Hello ", timestamp: "2026-01-01T00:00:02Z", originTabId: "tab-1" });
    h.emit({ type: "chat:streamChunk", streamId: "s-1", nodeId: "pi", eventType: "token", content: "world!", timestamp: "2026-01-01T00:00:03Z", originTabId: "tab-1" });
    h.emit({ type: "chat:streamComplete", streamId: "s-1", nodeId: "pi", finalContent: "Node pi completed in 42ms", originTabId: "tab-1" });
  });
}

describe("runProgrammaticChatPrompt", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("routes chat:userMessage and collects stream chunks, tool calls, pin, and context usage", async () => {
    const h = createTestHarness({
      routeMessage: (msg) => { h.routed.push(msg); emitTurnSequence(h); },
    });

    const res = await runProgrammaticChatPrompt("Say hi", h.deps, { tabId: "tab-1" });

    expect(h.focusSpy).toHaveBeenCalledTimes(1);
    expect(h.routed).toEqual([{ type: "chat:userMessage", text: "Say hi", tabId: "tab-1" }]);
    expect(res).toEqual({
      ok: true,
      tabId: "tab-1",
      response: "Hello world!",
      toolCalls: [{ name: "read_file", status: "completed" }],
      errors: [],
      enginePin: { sessionId: "sess-1", runId: "run-1" },
      contextUsage: { tabId: "tab-active-1", maxTokens: 16384 },
    });
    expect(h.disposeSpy).toHaveBeenCalledTimes(1);
    expect(h.listeners.size).toBe(0);
  });

  it("captures chat:error and still disposes listener when focus fails", async () => {
    const h = createTestHarness({
      focusView: vi.fn().mockRejectedValue(new Error("view unavailable")),
      routeMessage: (msg) => {
        h.routed.push(msg);
        queueMicrotask(() => {
          h.emit({ type: "chat:error", code: "PI_CONTEXT_BUDGET_EXCEEDED", message: "Prompt too large", retryable: false });
        });
      },
    });

    const res = await runProgrammaticChatPrompt("Huge prompt", h.deps);

    expect(res.ok).toBe(false);
    expect(res.tabId).toBe("tab-active-1");
    expect(res.errors).toEqual(["PI_CONTEXT_BUDGET_EXCEEDED: Prompt too large"]);
    expect(h.disposeSpy).toHaveBeenCalledTimes(1);
    expect(h.listeners.size).toBe(0);
  });

  it("captures synchronous chat:error emitted immediately after chat:streamComplete", async () => {
    const h = createTestHarness({
      routeMessage: (msg) => {
        h.routed.push(msg);
        queueMicrotask(() => {
          h.emit({ type: "chat:streamComplete", streamId: "s-2", nodeId: "pi", finalContent: "Node pi completed in 10ms", originTabId: "tab-active-1" });
          h.emit({ type: "chat:error", code: "PI_SESSION_TIMEOUT", message: "Timed out", retryable: true });
        });
      },
    });

    const res = await runProgrammaticChatPrompt("Slow prompt", h.deps);

    expect(res.ok).toBe(false);
    expect(res.errors).toEqual(["PI_SESSION_TIMEOUT: Timed out"]);
    expect(h.listeners.size).toBe(0);
  });

  it("times out safely and disposes listener when no terminal event arrives", async () => {
    vi.useFakeTimers();
    const h = createTestHarness();

    const pending = runProgrammaticChatPrompt("Hung prompt", h.deps, { timeoutMs: 250 });
    await vi.advanceTimersByTimeAsync(300);
    const res = await pending;

    expect(res.ok).toBe(false);
    expect(res.errors[0]).toContain("TIMEOUT");
    expect(h.disposeSpy).toHaveBeenCalledTimes(1);
    expect(h.listeners.size).toBe(0);
  });

  it("rejects empty prompts immediately without routing", async () => {
    const h = createTestHarness();
    const res = await runProgrammaticChatPrompt("   ", h.deps);

    expect(res.ok).toBe(false);
    expect(res.errors).toEqual(["Prompt text is required"]);
    expect(h.routed).toHaveLength(0);
  });
});

describe("collectChatDiagnostics", () => {
  it("reports boolean hasAuthToken and never exposes the raw token", async () => {
    const secretToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.TOP_SECRET_VALUE";
    const diag = await collectChatDiagnostics({
      mcpManager: { port: 48721 } as any,
      workspaceRoot: "C:/work/repo",
      tabId: "CHAT",
      engineSessionConfig: {
        baseUrl: "http://127.0.0.1:48721",
        getAuthToken: async () => secretToken,
        getProjectId: () => "proj-123",
      },
      getEnginePin: async () => ({ sessionId: "s-1", runId: "r-1" }),
    });

    expect(diag.backendUrl).toBe("http://127.0.0.1:48721");
    expect(diag.projectId).toBe("proj-123");
    expect(diag.hasAuthToken).toBe(true);
    expect(diag.enginePin).toEqual({ sessionId: "s-1", runId: "r-1" });
    expect(JSON.stringify(diag)).not.toContain(secretToken);
  });
});
