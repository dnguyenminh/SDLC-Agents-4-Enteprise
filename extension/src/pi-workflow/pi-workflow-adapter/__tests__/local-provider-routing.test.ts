/**
 * SA4E-369 UAT root-cause fix — session-first routing for keyless LOCAL
 * providers. Before the fix trySessionTurn early-returned false for
 * lmstudio/ollama/onnx ("local → legacy gateway path"), so createHost /
 * wirePeerSession never ran and the peer tools never existed in the user's
 * SDLC CHAT tab. After the fix ONLY key-requiring providers without a key
 * fall back to legacy; local providers proceed into the session path.
 * Shared mocks/adapter builder: local-provider-routing.fixture.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));

import { routingMocks, makeAdapter, makeKeyedAdapter, tryTurn } from './local-provider-routing.fixture.js';

describe('trySessionTurn — SA4E-369 local-provider routing fix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routingMocks.ensureSessionHost.mockResolvedValue({
      promptTurn: vi.fn(async () => ({ text: 'peers: [...]', toolCalls: [] })),
    });
  });

  it('ROUTE-01: lmstudio (keyless) PROCEEDS into the session path (pre-fix: early return false)', async () => {
    routingMocks.readProviderTurnConfig.mockReturnValue({
      providerId: 'lmstudio',
      baseUrl: 'http://localhost:1234/v1',
      configuredModelId: '',
      fallbackModelIds: [],
    });

    const adapter = makeAdapter();
    const handled = await tryTurn(adapter);

    expect(handled).toBe(true);
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledTimes(1);
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'lmstudio',
        baseUrl: 'http://localhost:1234/v1',
        tabId: 'tab-uat',
      })
    );
  });

  it('ROUTE-02: anthropic with a key → session path (unchanged cloud behavior)', async () => {
    routingMocks.readProviderTurnConfig.mockReturnValue({
      providerId: 'anthropic',
      baseUrl: undefined,
      configuredModelId: 'claude-sonnet-4',
      fallbackModelIds: [],
    });
    // Route through a REAL credential resolver stub — adapter.secrets undefined
    // would return false pre-check; give the adapter a secrets-backed resolver.
    const adapter = makeKeyedAdapter();

    const handled = await tryTurn(adapter);

    expect(handled).toBe(true);
    expect(routingMocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'anthropic', baseUrl: undefined })
    );
  });

  it('ROUTE-03: anthropic WITHOUT a key → still falls back to legacy (fail-closed kept)', async () => {
    routingMocks.readProviderTurnConfig.mockReturnValue({
      providerId: 'anthropic',
      baseUrl: undefined,
      configuredModelId: '',
      fallbackModelIds: [],
    });

    const adapter = makeAdapter(); // secrets undefined → no key
    const handled = await tryTurn(adapter);

    expect(handled).toBe(false);
    expect(routingMocks.ensureSessionHost).not.toHaveBeenCalled();
  });
});
