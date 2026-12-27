/**
 * SA4E-445 — shared fixture for the HTTP 400 context-overflow auto-recovery
 * tests (context-overflow-recovery.test.ts): turn-config + session-host
 * mocks, bare adapter builder, overflow host factories, recovery assertions.
 */
import { expect, vi } from 'vitest';
import { AdapterLegacyTurns } from '../adapter-legacy-turns.js';
import { TurnAbortRegistry } from '../adapter-turn-abort.js';

const { routingMocks } = vi.hoisted(() => {
  const routingMocks = {
    readProviderTurnConfig: vi.fn(),
    ensureSessionHost: vi.fn(),
    evictSessionHost: vi.fn(),
  };
  return { routingMocks };
});

export { routingMocks };

vi.mock('../../pi-provider-config-bridge.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pi-provider-config-bridge.js')>();
  return {
    ...actual,
    readProviderTurnConfig: (...args: unknown[]) => routingMocks.readProviderTurnConfig(...args),
  };
});

vi.mock('../../session-host/registry.js', () => ({
  ensureSessionHost: (...args: unknown[]) => routingMocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => routingMocks.evictSessionHost(...args),
  clearSessionHostCache: vi.fn(),
}));

vi.mock('../../pi-agent-session-host.js', () => ({
  ensureSessionHost: (...args: unknown[]) => routingMocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => routingMocks.evictSessionHost(...args),
  clearSessionHostCache: vi.fn(),
}));

vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));

/** StreamHandler fake for the recovery tab. */
function fakeStreamHandler() {
  const handler = {
    forTab: (_tabId: string) => handler, // per-turn view (StreamHandler.forTab) — the fake is its own view
    emitToken: vi.fn(),
    emitThinking: vi.fn(),
    emitComplete: vi.fn(),
    emitError: vi.fn(),
    setOriginTabId: vi.fn(),
    getOriginTabId: vi.fn(() => 'tab-recovery'),
  };
  return handler;
}

/** Store fake: single recovery tab, no history. */
function fakeStore() {
  return {
    activeTab: 'tab-recovery',
    getHistory: () => [],
    setHistory: vi.fn(),
    save: vi.fn(),
  };
}

/** Bare adapter WITHOUT the real constructor (MCP/skeleton side effects). */
export function makeAdapter() {
  const onEvent = vi.fn();
  const adapter = Object.create(AdapterLegacyTurns.prototype) as Record<string, unknown>;
  adapter.turnAbort = new TurnAbortRegistry(); // SA4E-454: harness bypasses the ctor, seed the abort scope
  adapter.onEvent = onEvent;
  adapter.workspaceRoot = '/ws';
  adapter.secrets = undefined;
  adapter.llmProvider = undefined;
  adapter.contextProbeState = { probeDone: false, detectedWindow: undefined };
  adapter.mcpBridge = {};
  adapter.streamHandler = fakeStreamHandler();
  adapter.store = fakeStore();
  return adapter;
}

export function turnArgs() {
  return [
    { currentPhase: 'implementation' } as never,
    'implement feature X',
    'COLLEX-64',
    'dev-agent',
    0,
    'stream-recovery-1',
    'tab-recovery',
  ] as const;
}

/** Runs one session turn against the bare adapter (typed view). */
export function tryTurn(adapter: unknown): Promise<boolean> {
  return (adapter as unknown as {
    trySessionTurn: (...a: unknown[]) => Promise<boolean>;
    contextProbeState: { probeDone: boolean; detectedWindow?: number };
  }).trySessionTurn(...turnArgs());
}

/** Probe state view of the adapter under test. */
export function probeStateOf(adapter: unknown): { probeDone: boolean; detectedWindow?: number } {
  return (adapter as unknown as { contextProbeState: { probeDone: boolean; detectedWindow?: number } }).contextProbeState;
}

/** First host: fails with the LM Studio 16K overflow error (counts attempts). */
function overflowFirstHost(counter: { attempt: number }) {
  return {
    promptTurn: vi.fn().mockImplementation(async () => {
      counter.attempt++;
      throw new Error(
        'HTTP 400: {"error":{"message":"This model\'s maximum context length is 16384 tokens. However, your request resulted in 20693 tokens","type":"exceed_context_size_error","param":"messages","code":"context_length_exceeded"}}'
      );
    }),
  };
}

/** Routes the overflow host until nCtxDetected = 16384, then the compacted host. */
export function routingHosts(counter: { attempt: number }): void {
  const firstHost = overflowFirstHost(counter);
  const secondHost = {
    promptTurn: vi.fn().mockResolvedValue({
      text: 'Turn completed with compacted small tier context',
      toolCalls: [],
    }),
  };
  routingMocks.ensureSessionHost.mockImplementation(async (opts: { nCtxDetected?: number }) => {
    if (opts.nCtxDetected === 16384) {
      return secondHost;
    }
    return firstHost;
  });
}

/** Host pair for the "available context size (16384 tokens)" overflow format. */
export function availableSizeHosts(counter: { calls: number }) {
  return async (opts: { nCtxDetected?: number }) => {
    counter.calls++;
    if (opts.nCtxDetected === 16384) {
      return { promptTurn: vi.fn().mockResolvedValue({ text: 'Recovered!', toolCalls: [] }) };
    }
    return {
      promptTurn: vi.fn().mockRejectedValue(
        new Error('Request exceeds the available context size (16384 tokens)')
      ),
    };
  };
}

/** Assertions for the successful overflow-recovery turn (post-retry state). */
export function expectRecoveryState(adapter: unknown, consoleLogSpy: ReturnType<typeof vi.spyOn>): void {
  expect(probeStateOf(adapter).detectedWindow).toBe(16384);
  expect(probeStateOf(adapter).probeDone).toBe(true);
  // Old host must be evicted
  expect(routingMocks.evictSessionHost).toHaveBeenCalledWith('/ws', 'tab-recovery');
  // ensureSessionHost must have been called twice (initial turn + retry with nCtxDetected = 16384)
  expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(2);
  expect(routingMocks.ensureSessionHost).toHaveBeenLastCalledWith(
    expect.objectContaining({
      tabId: 'tab-recovery',
      nCtxDetected: 16384,
    })
  );
  // Verified console log
  expect(consoleLogSpy).toHaveBeenCalledWith(
    expect.stringContaining('[ContextOverflowRecovery] Auto-compacted and retried turn with nCtx = 16384')
  );
}
