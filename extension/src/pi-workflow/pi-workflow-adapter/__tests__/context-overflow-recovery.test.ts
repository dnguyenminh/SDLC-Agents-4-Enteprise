/**
 * Unit tests for HTTP 400 Context Overflow Auto-Recovery (LM Studio 16K)
 * Tests auto-detection of n_ctx from 400 exceed_context_size_error,
 * probe state update, host eviction, and immediate single auto-retry.
 * Shared mocks/adapter builder: context-overflow.fixture.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  routingMocks,
  makeAdapter,
  tryTurn,
  probeStateOf,
  routingHosts,
  availableSizeHosts,
  expectRecoveryState,
} from './context-overflow.fixture.js';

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
    const counter = { attempt: 0 };
    routingHosts(counter);

    const adapter = makeAdapter();
    const handled = await tryTurn(adapter);

    expect(handled).toBe(true);
    expect(counter.attempt).toBe(1);
    expectRecoveryState(adapter, consoleLogSpy);
    consoleLogSpy.mockRestore();
  });

  it('parses "available context size (16384 tokens)" format and recovers', async () => {
    const counter = { calls: 0 };
    routingMocks.ensureSessionHost.mockImplementation(availableSizeHosts(counter));

    const adapter = makeAdapter();
    const handled = await tryTurn(adapter);

    expect(handled).toBe(true);
    expect(counter.calls).toBe(2);
    expect(probeStateOf(adapter).detectedWindow).toBe(16384);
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
    const handled = await tryTurn(adapter);

    expect(handled).toBe(true);
  });

  it('does NOT retry when error is non-context-overflow (e.g. 500 or 401)', async () => {
    routingMocks.ensureSessionHost.mockResolvedValue({
      promptTurn: vi.fn().mockRejectedValue(new Error('500 Internal Server Error: Model crashed')),
    });

    const adapter = makeAdapter();
    const handled = await tryTurn(adapter);

    expect(handled).toBe(false);
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(1);
    expect(routingMocks.evictSessionHost).not.toHaveBeenCalled();
    expect(probeStateOf(adapter).detectedWindow).toBeUndefined();
  });

  it('does NOT loop infinitely if retry also fails with 400 context overflow (max 1 retry)', async () => {
    routingMocks.ensureSessionHost.mockResolvedValue({
      promptTurn: vi.fn().mockRejectedValue(
        new Error('400 exceed_context_size_error: available context size (16384 tokens)')
      ),
    });

    const adapter = makeAdapter();
    const handled = await tryTurn(adapter);

    expect(handled).toBe(false);
    // ensureSessionHost called at most 2 times: initial turn + 1 retry
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(2);
  });
});
