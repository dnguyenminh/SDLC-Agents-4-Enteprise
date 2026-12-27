/**
 * SA4E-369/370 — shared fixture for the session-vs-legacy routing tests
 * (pi-session-routing.test.ts + pi-session-routing-tab-origin.test.ts):
 * scripted session-host mocks, vscode config stub, adapter builder and
 * shared routing assertions.
 */
import { beforeEach, afterEach, expect, vi } from 'vitest';
import type { MutableModels } from '@earendil-works/pi-ai';
import { PiWorkflowAdapter } from '../pi-workflow-adapter.js';
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';

const { mockConfigValues, mocks } = vi.hoisted(() => {
  const promptTurn = vi.fn(async (
    text: string,
    onToken?: (t: string) => void,
    onToolEvent?: (e: { phase: string; id: string; name: string }) => void,
    onThinking?: (t: string) => void,
    images?: { images: import('../session-host/types.js').TurnImage[] }
  ) => {
    onToken?.('routed via session');
    onToolEvent?.({ phase: 'start', id: 't-live', name: 'read' });
    return { text: 'routed via session', toolCalls: [], sessionFile: '/s.jsonl' };
  });
  const mocks = {
    promptTurn,
    ensureSessionHost: vi.fn(async () => ({ promptTurn, getSessionFile: () => '/s.jsonl', dispose: vi.fn() })),
  };
  return { mockConfigValues: {} as Record<string, unknown>, mocks };
});

export { mockConfigValues, mocks };

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: vi.fn(() => ({
      get: (k: string, d: unknown) => (k in mockConfigValues ? mockConfigValues[k] : d),
    })),
  },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));

vi.mock('../pi-agent-session-host.js', () => ({
  ensureSessionHost: (...a: unknown[]) =>
    (mocks.ensureSessionHost as (...a: unknown[]) => Promise<unknown>)(...a),
  clearSessionHostCache: () => undefined,
}));

export function chatErrors(onEvent: ReturnType<typeof vi.fn>) {
  return onEvent.mock.calls
    .map((c: unknown[]) => c[0] as ChatExtToWebviewMessage)
    .filter((m) => (m as { type?: string }).type === 'chat:error');
}

/** Test secrets stub (the cloud session path requires an API key). */
export const testSecrets = { get: async () => 'sk-x', store: async () => undefined, delete: async () => undefined };

/** Builds the adapter under test for the routing scenarios. */
export function makeRoutingAdapter(onEvent: ReturnType<typeof vi.fn>, models: MutableModels, withSecrets = false) {
  const baseOpts = {
    mcpManager: { status: 'running' } as never,
    workspaceRoot: 'C:/ws/test',
    onEvent: onEvent as (msg: ChatExtToWebviewMessage) => void,
    models,
  };
  return withSecrets
    ? new PiWorkflowAdapter({ ...baseOpts, secrets: testSecrets as never })
    : new PiWorkflowAdapter(baseOpts);
}

/** Registers the per-file routing hooks (call once per test file). */
export function setupRoutingScaffold(): void {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    for (const k of Object.keys(mockConfigValues)) delete mockConfigValues[k];
    mocks.ensureSessionHost.mockClear();
    mocks.promptTurn.mockClear();
  });
  afterEach(() => {
    delete process.env.NODE_ENV;
  });
}

/** Asserts the cloud session routing contract (host opts + promptTurn wiring). */
export function expectCloudRoutingWiring(onEvent: ReturnType<typeof vi.fn>): void {
  expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
    expect.objectContaining({ workspaceRoot: 'C:/ws/test', providerId: 'anthropic', apiKey: 'sk-x' })
  );
  // SA4E-365: promptTurn now also receives the onThinking callback (F2 wiring).
  // SA4E-445 S3: the 5th arg carries the per-turn repetitive-tool-call guard.
  expect(mocks.promptTurn).toHaveBeenCalledWith(
    'hi', expect.any(Function), expect.any(Function), expect.any(Function),
    expect.objectContaining({ repetitiveGuard: expect.anything() })
  );
  expect(chatErrors(onEvent)).toEqual([]);
}

/** Asserts live tool progress + shared turn streamId across two turns. */
export async function assertToolProgressAndStreamIdentity(adapter: PiWorkflowAdapter, onEvent: ReturnType<typeof vi.fn>): Promise<void> {
  // Live tool progress reaches the webview as a tool block.
  const toolMsgs = onEvent.mock.calls
    .map((c: unknown[]) => c[0] as { type?: string; toolCall?: { name?: string } })
    .filter((m) => m.type === 'chat:toolCall');
  expect(toolMsgs.length).toBe(1);
  expect(toolMsgs[0].toolCall?.name).toBe('read');
  // Streaming identity: tokens and completion share ONE turn streamId.
  const tokenSpy = vi.spyOn(adapter.getStreamHandler(), 'emitToken');
  const completeSpy = vi.spyOn(adapter.getStreamHandler(), 'emitComplete');
  await adapter.invokeChat('second turn');
  const tokenIds = tokenSpy.mock.calls.map((c) => c[2]);
  const completeIds = completeSpy.mock.calls.map((c) => c[2]);
  expect(tokenIds.length).toBeGreaterThan(0);
  expect(completeIds).toHaveLength(1);
  expect(new Set([...tokenIds, ...completeIds]).size).toBe(1);
}
