/**
 * SA4E-454 — two coordinator-side follow-ups to the 429 path:
 *  - 4b: NVIDIA NIM's DEGRADED-function overload (HTTP 400) is retryable — the
 *    coordinator waits out the cooldown + retries instead of dying at 0.24s and
 *    falling into the fallback chain.
 *  - 4c: the post-worker fallback report renders on its OWN `-fallback` stream
 *    (a fresh bubble at the very bottom), never the stale turn stream.
 * Split from sa4e-454-1d2-429-handler.test.ts to keep that file ≤200 lines.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { routingMocks, fallbackMocks } = vi.hoisted(() => ({
  routingMocks: { readProviderTurnConfig: vi.fn() },
  fallbackMocks: { deliverFallback: vi.fn(async (): Promise<string | null> => null) },
}));

vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
vi.mock('../../pi-provider-config-bridge.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../pi-provider-config-bridge.js')>();
  return { ...actual, readProviderTurnConfig: (...a: unknown[]) => routingMocks.readProviderTurnConfig(...a) };
});
vi.mock('../../session-host/registry.js', () => ({
  evictSessionHost: vi.fn(), abortSessionHost: vi.fn(async () => false),
  ensureSessionHost: vi.fn(), clearSessionHostCache: vi.fn(),
}));
vi.mock('../../peer/session-gateway-state.js', () => ({
  getProviderContext: () => undefined, learnNCtx: () => undefined,
}));
vi.mock('../../session-host/coordinator-fallback-delivery.js', () => ({
  deliverFallbackCoordinatorReport: (...a: unknown[]) => fallbackMocks.deliverFallback(...a),
}));

import { COOLDOWN_429_MS, clear429State, handle429Error } from '../adapter-session-429.js';
import { handleTurnError } from '../adapter-session-turn-errors.js';

let tabSeq = 0;
function makeCtx() {
  const endTurn = vi.fn(async () => undefined);
  const emitToken = vi.fn();
  const emitComplete = vi.fn();
  const emitRetry = vi.fn();
  const retryTurn = vi.fn(async () => true);
  const ctx = {
    streamHandler: { setOriginTabId: vi.fn(), emitComplete, emitRetry, emitToken },
    onEvent: vi.fn(),
    engineLifecycle: { endTurn },
    retryTurn,
    contextProbeState: { probeDone: false, detectedWindow: undefined },
    workspaceRoot: '/ws',
  };
  return { ctx: ctx as never, endTurn, emitToken, emitComplete, emitRetry, retryTurn };
}

function makeArgs(tabId: string) {
  return {
    state: { currentPhase: 'implementation' }, chatInput: 'do it', ticketKey: 'SA4E-454',
    role: 'sm-agent', timeoutMs: 0, turnStreamId: 'stream-1', originTabId: tabId, isRetry: false,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  routingMocks.readProviderTurnConfig.mockReturnValue({
    providerId: 'anthropic', configuredModelId: 'main-model', fallbackModelIds: ['fb-a', 'fb-b'],
  });
});

afterEach(() => { vi.useRealTimers(); });

describe('SA4E-454 4b — DEGRADED-function overload is retryable', () => {
  it('routes the NVIDIA NIM DEGRADED 400 to cooldown+retry, NOT the terminal/fallback path', async () => {
    vi.useFakeTimers();
    const tabId = `tab-deg-${++tabSeq}`;
    const { ctx, endTurn, retryTurn } = makeCtx();
    const err = new Error('HTTP 400 {"detail":"Function id ntr: DEGRADED function cannot be invoked"}');
    const p = handleTurnError(ctx, makeArgs(tabId), {} as never, Date.now(), err);
    await vi.advanceTimersByTimeAsync(COOLDOWN_429_MS + 1);
    const handled = await p;

    expect(handled).toBe(true);
    expect(retryTurn).toHaveBeenCalledTimes(1); // cooldown → same-model retry
    expect(endTurn).not.toHaveBeenCalled(); // ⛔ never FAILED for a retryable overload
    clear429State(tabId);
  });

  it('shows the Provider-overloaded (DEGRADED) label, NOT "Rate limited (429)"', async () => {
    vi.useFakeTimers();
    const tabId = `tab-deglabel-${++tabSeq}`;
    const { ctx, emitRetry } = makeCtx();
    const p = handle429Error(ctx, makeArgs(tabId), {} as never, Date.now(), 'HTTP 400 {"detail":"DEGRADED function cannot be invoked"}');
    await vi.advanceTimersByTimeAsync(2001); // attempt 1 backoff ∈ [1s, 2s]
    await p;
    const label = emitRetry.mock.calls[0][4] as string;
    expect(label).toContain('Provider overloaded (DEGRADED)');
    expect(label).not.toBe('Rate limited (429)');
    clear429State(tabId);
  });
});

describe('SA4E-454 4c — post-worker fallback report uses its own stream', () => {
  it('delivers the fallback report on a NEW `-fallback` stream (bottom bubble)', async () => {
    const tabId = `tab-fb-${++tabSeq}`;
    fallbackMocks.deliverFallback.mockResolvedValueOnce('FALLBACK REPORT');
    const { ctx, emitToken, emitComplete, endTurn } = makeCtx();
    const state = { autoDelegation: { rounds: [] } } as never;
    const handled = await handleTurnError(ctx, makeArgs(tabId), state, Date.now(), new Error('coordinator crashed'));

    expect(handled).toBe(true);
    expect(endTurn).toHaveBeenCalledTimes(1); // the coordinator DID fail …
    expect(emitToken).toHaveBeenCalledWith('pi', 'FALLBACK REPORT', 'stream-1-fallback');
    // … but the report is a NEW bubble at the bottom, never the stale stream.
    expect(emitComplete).toHaveBeenCalledWith('pi', expect.any(Number), 'stream-1-fallback');
  });
});