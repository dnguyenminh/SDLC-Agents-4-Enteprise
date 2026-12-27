/**
 * SA4E-454 Đợt 1 — 1D-2 429 handler flows (adapter-session-429.ts +
 * adapter-session-turn-errors.ts):
 *  - cooldown → same-model retry with NO endTurn('FAILED') first;
 *  - Retry-After honored over the 30s default; user Stop aborts the cooldown;
 *  - exhausted retries walk the SESSION-SCOPED fallback chain, then claim
 *    the turn with a retryable chat:error (never the legacy engine);
 *  - handleTurnError routes 429 BEFORE the terminal lifecycle.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { routingMocks } = vi.hoisted(() => ({
  routingMocks: { readProviderTurnConfig: vi.fn() },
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

import {
  MAX_429_RETRIES, clear429State, handle429Error, record429Hit,
} from '../adapter-session-429.js';
import { handleTurnError } from '../adapter-session-turn-errors.js';
import { SessionPromptError } from '../../session-host/prompt-error.js';

let tabSeq = 0;
function makeCtx(retryImpl?: () => Promise<boolean>) {
  const onEvent = vi.fn();
  const endTurn = vi.fn(async () => undefined);
  const emitRetry = vi.fn();
  const retryTurn = vi.fn(retryImpl ?? (async () => true));
  const ctx = {
    streamHandler: { setOriginTabId: vi.fn(), emitComplete: vi.fn(), emitRetry },
    onEvent,
    engineLifecycle: { endTurn },
    retryTurn,
    contextProbeState: { probeDone: false, detectedWindow: undefined },
  };
  return { ctx: ctx as never, onEvent, endTurn, emitRetry, retryTurn };
}

function makeArgs(tabId: string) {
  return {
    state: { currentPhase: 'implementation' },
    chatInput: 'do it', ticketKey: 'SA4E-454', role: 'sm-agent',
    timeoutMs: 0, turnStreamId: 'stream-1', originTabId: tabId, isRetry: false,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  routingMocks.readProviderTurnConfig.mockReturnValue({
    providerId: 'anthropic', configuredModelId: 'main-model',
    fallbackModelIds: ['fb-a', 'fb-b'],
  });
});

afterEach(() => { vi.useRealTimers(); });

describe('SA4E-454 1D-2 — handle429Error cooldown → same-model retry', () => {
  it('emits the retry event with the exponential backoff, retries — NO endTurn(FAILED) first', async () => {
    vi.useFakeTimers();
    const tabId = `tab-429-${++tabSeq}`;
    const { ctx, onEvent, endTurn, emitRetry, retryTurn } = makeCtx();
    const p = handle429Error(ctx, makeArgs(tabId), {} as never, Date.now(), 'HTTP 429 Too Many Requests');
    await vi.advanceTimersByTimeAsync(2001); // attempt 1 backoff ∈ [1s, 2s]
    const handled = await p;
    expect(handled).toBe(true);
    expect(emitRetry.mock.calls[0][3]).toBeGreaterThanOrEqual(1000); // exponential …
    expect(emitRetry.mock.calls[0][3]).toBeLessThanOrEqual(2000);
    expect(emitRetry.mock.calls[0][4]).toBe('Rate limited (429)'); // not DEGRADED → 429 label
    expect(retryTurn).toHaveBeenCalledTimes(1);
    expect(endTurn).not.toHaveBeenCalled(); // ⛔ never FAILED before a retry
    expect(onEvent).not.toHaveBeenCalled();
    clear429State(tabId);
  });

  it('honors Retry-After over the 30s default', async () => {
    vi.useFakeTimers();
    const tabId = `tab-ra-${++tabSeq}`;
    const { ctx, emitRetry } = makeCtx();
    const p = handle429Error(ctx, makeArgs(tabId), {} as never, Date.now(), 'HTTP 429 Retry-After: 2');
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(emitRetry.mock.calls[0][3]).toBe(2000);
    clear429State(tabId);
  });

  it('aborts the cooldown on user Stop → cancelled error, no retry, no FAILED', async () => {
    const tabId = `tab-abort-${++tabSeq}`;
    const { ctx, onEvent, endTurn, retryTurn } = makeCtx();
    const c = new AbortController();
    c.abort();
    const args = { ...(makeArgs(tabId) as object), abortSignal: c.signal } as never;
    const handled = await handle429Error(ctx, args, {} as never, Date.now(), 'HTTP 429');

    expect(handled).toBe(true);
    expect(retryTurn).not.toHaveBeenCalled();
    expect(endTurn).not.toHaveBeenCalled();
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'chat:error', code: 'PI_TURN_CANCELLED', retryable: false,
    }));
    clear429State(tabId);
  });
});

describe('SA4E-454 1D-2 — fallback chain is session-scoped, exhaustion is retryable', () => {
  it('after MAX retries it walks the fallback models, then claims the turn retryable', async () => {
    const tabId = `tab-exh-${++tabSeq}`;
    for (let i = 0; i < MAX_429_RETRIES + 1; i++) record429Hit(tabId); // attempt MAX+1 > MAX
    const { ctx, onEvent, endTurn, retryTurn } = makeCtx(async () => false);
    const handled = await handle429Error(ctx, makeArgs(tabId), {} as never, Date.now(), 'HTTP 429');

    expect(handled).toBe(true);
    // fb-a then fb-b (session-scoped overrides — no global write anywhere)
    expect(retryTurn.mock.calls.map((c) => c[0])).toEqual([
      { overrideModelId: 'fb-a', fallbackIndex: 1 },
      { overrideModelId: 'fb-b', fallbackIndex: 2 },
    ]);
    // terminal branch only: endTurn(FAILED) exactly once, then a RETRYABLE error
    expect(endTurn).toHaveBeenCalledTimes(1);
    expect(endTurn.mock.calls[0][1]).toBe('FAILED');
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'chat:error', code: 'PI_SESSION_LLM_ERROR', retryable: true,
    }));
    clear429State(tabId);
  });

  it('a successful fallback stops the chain (no exhaustion error)', async () => {
    const tabId = `tab-ok-${++tabSeq}`;
    for (let i = 0; i < MAX_429_RETRIES + 1; i++) record429Hit(tabId);
    const { ctx, onEvent, endTurn, retryTurn } = makeCtx(async () => true);
    const handled = await handle429Error(ctx, makeArgs(tabId), {} as never, Date.now(), 'HTTP 429');

    expect(handled).toBe(true);
    expect(retryTurn).toHaveBeenCalledTimes(1);
    expect(retryTurn.mock.calls[0][0]).toEqual({ overrideModelId: 'fb-a', fallbackIndex: 1 });
    expect(endTurn).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
    clear429State(tabId);
  });
});

describe('SA4E-454 1D-2 — handleTurnError routes 429 BEFORE the terminal lifecycle', () => {
  it('a 429 never marks the engine step FAILED before retrying', async () => {
    vi.useFakeTimers();
    const tabId = `tab-route-${++tabSeq}`;
    const { ctx, endTurn, retryTurn } = makeCtx();
    const p = handleTurnError(ctx, makeArgs(tabId), {} as never, Date.now(), new Error('HTTP 429 Too Many Requests'));
    await vi.advanceTimersByTimeAsync(2001); // attempt 1 backoff ∈ [1s, 2s]
    const handled = await p;

    expect(handled).toBe(true);
    expect(retryTurn).toHaveBeenCalledTimes(1);
    expect(endTurn).not.toHaveBeenCalled(); // ⛔ the 1D-2 fix
    clear429State(tabId);
  });

  it('a session prompt error ends FAILED once and emits a retryable chat:error', async () => {
    const tabId = `tab-spe-${++tabSeq}`;
    const { ctx, onEvent, endTurn } = makeCtx();
    const handled = await handleTurnError(ctx, makeArgs(tabId), {} as never, Date.now(), new SessionPromptError('model crashed'));

    expect(handled).toBe(true);
    expect(endTurn).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'chat:error', code: 'PI_SESSION_LLM_ERROR', retryable: true,
    }));
  });

  it('a context overflow still auto-recovers + retries exactly once', async () => {
    const tabId = `tab-ovf-${++tabSeq}`;
    const { ctx, endTurn, retryTurn } = makeCtx();
    const err = new Error('HTTP 400 exceed_context_size_error: maximum context length is 16384');
    const handled = await handleTurnError(ctx, makeArgs(tabId), {} as never, Date.now(), err);

    expect(handled).toBe(true);
    expect(endTurn).toHaveBeenCalledTimes(1);
    expect(retryTurn).toHaveBeenCalledTimes(1);
    expect((ctx as never as { contextProbeState: { detectedWindow?: number } }).contextProbeState.detectedWindow).toBe(16384);
  });

  it('an unknown error still returns false (legacy fail-safe path)', async () => {
    const tabId = `tab-gen-${++tabSeq}`;
    const { ctx } = makeCtx();
    const handled = await handleTurnError(ctx, makeArgs(tabId), {} as never, Date.now(), new Error('weird failure'));
    expect(handled).toBe(false);
  });
});
