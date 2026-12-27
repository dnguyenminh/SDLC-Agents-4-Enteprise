/**
 * Shared fixture for ChatPanelProvider compaction tests
 * (split from chat-panel-provider.compaction.test.ts, SA4E-339).
 */
import { vi } from "vitest";
import { ChatPanelProvider } from "../chat-panel-provider";

function makeMockEngine() {
  return {
    getDetectedContextWindow: vi.fn().mockReturnValue(128000),
    getChatHistory: vi.fn().mockReturnValue([]),
    setChatHistory: vi.fn(),
    listAvailableTools: vi.fn().mockResolvedValue([]),
    getActiveTabId: vi.fn().mockReturnValue("tab-1"),
  };
}

function makeMockTracker() {
  return {
    setMaxTokens: vi.fn(),
    updateFromMessages: vi.fn(),
    updateSteeringTokens: vi.fn(),
    addToolTokens: vi.fn(),
    getUsagePayload: vi.fn().mockReturnValue({
      total: { tokens: 1000, percentage: 10 },
      maxTokens: 128000,
      conversation: { tokens: 1000, percentage: 10 },
      mcpTools: { tokens: 0, percentage: 0 },
      steering: { tokens: 0, percentage: 0 },
    }),
  };
}

export function createCompactionHarness() {
  const webviewMessages: any[] = [];
  const mockEngine = makeMockEngine();
  const provider = new ChatPanelProvider(
    { fsPath: "/mock/path" } as any,
    { onStatusChange: vi.fn() } as any,
    "/mock/ws",
  );
  provider.engine = mockEngine;
  vi.spyOn(provider, "sendToWebview").mockImplementation((msg: any) => {
    webviewMessages.push(msg);
  });
  provider.contextUsageTracker = makeMockTracker();
  return { provider, mockEngine, webviewMessages };
}