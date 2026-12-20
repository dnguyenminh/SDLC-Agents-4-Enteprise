/**
 * Unit tests for HTTP 400 Context Overflow Auto-Recovery (LM Studio 16K)
 * Tests auto-detection of n_ctx from 400 exceed_context_size_error,
 * probe state update, host eviction, and immediate single auto-retry.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { routingMocks } = vi.hoisted(() => {
  const routingMocks = {
    readProviderTurnConfig: vi.fn(),
    ensureSessionHost: vi.fn(),
    evictSessionHost: vi.fn(),
  };
  return { routingMocks };
});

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

import { AdapterLegacyTurns } from '../adapter-legacy-turns.js';
import { TurnAbortRegistry } from '../adapter-turn-abort.js';

function makeAdapter() {
  const onEvent = vi.fn();
  const adapter = Object.create(AdapterLegacyTurns.prototype) as Record<string, unknown>;
  adapter.turnAbort = new TurnAbortRegistry(); // SA4E-454: harness bypasses the ctor, seed the abort scope
  adapter.onEvent = onEvent;
  adapter.workspaceRoot = '/ws';
  adapter.secrets = undefined;
  adapter.llmProvider = undefined;
  adapter.contextProbeState = { probeDone: false, detectedWindow: undefined };
  adapter.mcpBridge = {};
  adapter.streamHandler = {
    emitToken: vi.fn(),
    emitThinking: vi.fn(),
    emitComplete: vi.fn(),
    emitError: vi.fn(),
    setOriginTabId: vi.fn(),
    getOriginTabId: vi.fn(() => 'tab-recovery'),
  };
  adapter.store = {
    activeTab: 'tab-recovery',
    getHistory: () => [],
    setHistory: vi.fn(),
    save: vi.fn(),
  };
  return adapter;
}

function turnArgs() {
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

describe('HTTP 400 Context Overflow Auto-Recovery (LM Studio)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routingMocks.readProviderTurnConfig.mockReturnValue({
      providerId: 'lmstudio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      configuredModelId: 'qwen2.5-coder-7b',
      fallbackModelIds: [],
    });
  });

  it('catches HTTP 400 exceed_context_size_error, extracts 16384, updates probe state, evicts host, and retries turn successfully', async () => {
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    let attempt = 0;
    const firstHost = {
      promptTurn: vi.fn().mockImplementation(async () => {
        attempt++;
        throw new Error(
          'HTTP 400: {"error":{"message":"This model\'s maximum context length is 16384 tokens. However, your request resulted in 20693 tokens","type":"exceed_context_size_error","param":"messages","code":"context_length_exceeded"}}'
        );
      }),
    };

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

    const adapter = makeAdapter();
    const handled = await (adapter as unknown as {
      trySessionTurn: (...a: unknown[]) => Promise<boolean>;
      contextProbeState: { probeDone: boolean; detectedWindow?: number };
    }).trySessionTurn(...turnArgs());

    expect(handled).toBe(true);
    expect(attempt).toBe(1);

    // Context probe state must be updated to 16384 and marked probeDone
    const probeState = (adapter as unknown as { contextProbeState: { probeDone: boolean; detectedWindow?: number } }).contextProbeState;
    expect(probeState.detectedWindow).toBe(16384);
    expect(probeState.probeDone).toBe(true);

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

    consoleLogSpy.mockRestore();
  });

  it('parses "available context size (16384 tokens)" format and recovers', async () => {
    let callCount = 0;
    routingMocks.ensureSessionHost.mockImplementation(async (opts: { nCtxDetected?: number }) => {
      callCount++;
      if (opts.nCtxDetected === 16384) {
        return {
          promptTurn: vi.fn().mockResolvedValue({ text: 'Recovered!', toolCalls: [] }),
        };
      }
      return {
        promptTurn: vi.fn().mockRejectedValue(
          new Error('Request exceeds the available context size (16384 tokens)')
        ),
      };
    });

    const adapter = makeAdapter();
    const handled = await (adapter as unknown as {
      trySessionTurn: (...a: unknown[]) => Promise<boolean>;
      contextProbeState: { probeDone: boolean; detectedWindow?: number };
    }).trySessionTurn(...turnArgs());

    expect(handled).toBe(true);
    expect(callCount).toBe(2);
    const probeState = (adapter as unknown as { contextProbeState: { probeDone: boolean; detectedWindow?: number } }).contextProbeState;
    expect(probeState.detectedWindow).toBe(16384);
  });

  it('parses n_ctx: 16384 format and recovers', async () => {
    routingMocks.ensureSessionHost.mockImplementation(async (opts: { nCtxDetected?: number }) => {
      if (opts.nCtxDetected === 16384) {
        return { promptTurn: vi.fn().mockResolvedValue({ text: 'OK', toolCalls: [] }) };
      }
      return {
        promptTurn: vi.fn().mockRejectedValue(
          new Error('400 Bad Request: exceed_context_size_error "n_ctx": 16384')
        ),
      };
    });

    const adapter = makeAdapter();
    const handled = await (adapter as unknown as {
      trySessionTurn: (...a: unknown[]) => Promise<boolean>;
    }).trySessionTurn(...turnArgs());

    expect(handled).toBe(true);
  });

  it('does NOT retry when error is non-context-overflow (e.g. 500 or 401)', async () => {
    routingMocks.ensureSessionHost.mockResolvedValue({
      promptTurn: vi.fn().mockRejectedValue(new Error('500 Internal Server Error: Model crashed')),
    });

    const adapter = makeAdapter();
    const handled = await (adapter as unknown as {
      trySessionTurn: (...a: unknown[]) => Promise<boolean>;
      contextProbeState: { probeDone: boolean; detectedWindow?: number };
    }).trySessionTurn(...turnArgs());

    expect(handled).toBe(false);
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(1);
    expect(routingMocks.evictSessionHost).not.toHaveBeenCalled();
    const probeState = (adapter as unknown as { contextProbeState: { probeDone: boolean; detectedWindow?: number } }).contextProbeState;
    expect(probeState.detectedWindow).toBeUndefined();
  });

  it('does NOT loop infinitely if retry also fails with 400 context overflow (max 1 retry)', async () => {
    routingMocks.ensureSessionHost.mockResolvedValue({
      promptTurn: vi.fn().mockRejectedValue(
        new Error('400 exceed_context_size_error: available context size (16384 tokens)')
      ),
    });

    const adapter = makeAdapter();
    const handled = await (adapter as unknown as {
      trySessionTurn: (...a: unknown[]) => Promise<boolean>;
    }).trySessionTurn(...turnArgs());

    expect(handled).toBe(false);
    // ensureSessionHost called at most 2 times: initial turn + 1 retry
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(2);
  });
});
