/**
 * SA4E-369 UAT layer-3 fix — the gateway seam injects the captured provider
 * context (baseUrl/apiKey/mcpBridge — captured from the FIRST host creation)
 * into every PeerSessionRequest. Without it, a peer turn dispatching to a tab
 * with NO cached host could not create one: keyless → no gateway baseUrl →
 * PI_MODEL_UNRESOLVED; cloud → no key → "Provider is not configured". The
 * task died as PEER_003 in the receiving tab (UAT 2026-10-23 23:08).
 * Identity fields (tab/role/workspaceRoot) always stay registry-sourced (SEC-08).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    ensureSessionHost: vi.fn(async () => ({ promptTurn: vi.fn(async () => ({ text: 'ok' })) })),
    evictSessionHost: vi.fn(),
  },
}));

vi.mock('../../session-host/registry.js', () => ({
  ensureSessionHost: (...args: unknown[]) => mocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => mocks.evictSessionHost(...args),
}));

import {
  sessionHostGateway,
  setSessionHostGatewayContext,
  resetSessionHostGatewayContext,
  resetLearnedNCtx,
  learnNCtx,
  getLearnedNCtx,
} from '../session-gateway.js';
import type { PeerSessionRequest } from '../types.js';

const IDENTITY: PeerSessionRequest = {
  workspaceRoot: '/ws',
  providerId: 'lmstudio',
  configuredModelId: '',
  role: '',
  activeAgentId: '',
  tabId: 'tab-b',
};

describe('sessionHostGateway — provider context injection (UAT layer-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionHostGatewayContext();
    resetLearnedNCtx();
  });

  it('GATEWAY-01: no context captured → request passes through unchanged (identity only)', async () => {
    await sessionHostGateway.ensureSessionHost(IDENTITY);
    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(IDENTITY);
  });

  it('GATEWAY-02: context injected — baseUrl/apiKey/mcpBridge/nCtxDetected ride along; identity stays registry-sourced', async () => {
    setSessionHostGatewayContext({
      providerId: 'lmstudio',
      baseUrl: 'http://localhost:1234/v1',
      apiKey: 'keyless-local',
      configuredModelId: '',
      mcpBridge: { bridge: true },
      nCtxDetected: 65536,
    });

    await sessionHostGateway.ensureSessionHost(IDENTITY);

    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({
        // identity (SEC-08) — untouched
        workspaceRoot: '/ws',
        tabId: 'tab-b',
        role: '',
        activeAgentId: '',
        // provider context — merged
        baseUrl: 'http://localhost:1234/v1',
        apiKey: 'keyless-local',
        mcpBridge: { bridge: true },
        nCtxDetected: 65536,
      })
    );
  });

  it('GATEWAY-03: empty registry configuredModelId does NOT override the working context value', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', configuredModelId: 'qwen-text', baseUrl: 'http://localhost:1234/v1' });

    await sessionHostGateway.ensureSessionHost(IDENTITY);

    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ configuredModelId: 'qwen-text' })
    );
  });

  it('GATEWAY-04: explicit request fields win over the context (no stomp)', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', baseUrl: 'http://context-url/v1', configuredModelId: 'ctx-model' });

    await sessionHostGateway.ensureSessionHost({ ...IDENTITY, configuredModelId: 'req-model' });

    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ configuredModelId: 'req-model', baseUrl: 'http://context-url/v1' })
    );
  });

  it('GATEWAY-05: local LLM (lmstudio/localhost) without explicit nCtxDetected falls back to 16384', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1', configuredModelId: 'qwen' });

    await sessionHostGateway.ensureSessionHost(IDENTITY);

    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ nCtxDetected: 16384, providerId: 'lmstudio' })
    );
  });

  // SA4E-445 regression (UAT 22:37): everything assumed a 16K window while the
  // real server enforced 8960 — worker requests died with
  // "exceed_context_size_error: 11482 > 8960". The provider error is ground
  // truth: learn it, evict the host, and use it for every subsequent host.
  it('GATEWAY-06: a provider exceed error teaches the REAL window and wins over the stale probe', async () => {
    setSessionHostGatewayContext({
      providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1', configuredModelId: 'qwen', nCtxDetected: 65536,
    });

    const learned = learnNCtx('lmstudio', 'qwen', 'exceed_context_size_error: 11482 > 8960');
    expect(learned).toBe(8960);
    expect(getLearnedNCtx('lmstudio', 'qwen')).toBe(8960);

    await sessionHostGateway.ensureSessionHost(IDENTITY);

    expect(mocks.ensureSessionHost).toHaveBeenCalledWith(
      expect.objectContaining({ nCtxDetected: 8960 })
    );
  });

  // SA4E-445 self-heal (UAT 23:00): a worker overflowed on a stale/wrong window
  // (registry said 32K/16K, the server enforced 8960). The gateway learns the
  // real window, evicts the oversized host, REBUILDS with it (budgets shrink),
  // and retries the SAME prompt once — the worker recovers in place instead of
  // dying and waiting for a delegation retry round.
  it('GATEWAY-07: a failing peer turn self-heals — learns the window, rebuilds, retries once', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1', configuredModelId: 'qwen' });
    mocks.ensureSessionHost.mockResolvedValueOnce({
      promptTurn: vi.fn(async () => { throw new Error('exceed_context_size_error: 11482 > 8960'); }),
    });

    const executor = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, configuredModelId: 'qwen' });
    const result = await executor.promptTurn('x');

    // The rebuild (default success mock) answered the retry.
    expect(result.text).toBe('ok');
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(2);
    expect(mocks.evictSessionHost).toHaveBeenCalledWith('/ws', 'tab-b');
    // The rebuild carried the learned REAL window.
    expect(mocks.ensureSessionHost).toHaveBeenLastCalledWith(
      expect.objectContaining({ nCtxDetected: 8960 })
    );
    expect(getLearnedNCtx('lmstudio', 'qwen')).toBe(8960);
  });

  it('GATEWAY-09: a repeat overflow (window already known) rethrows WITHOUT another rebuild — no self-heal loop', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1', configuredModelId: 'qwen' });
    let rebuiltTurns = 0;
    mocks.ensureSessionHost
      .mockResolvedValueOnce({ promptTurn: vi.fn(async () => { throw new Error('exceed_context_size_error: 11482 > 8960'); }) })
      .mockResolvedValueOnce({
        promptTurn: vi.fn(async () => {
          rebuiltTurns++;
          if (rebuiltTurns === 1) return { text: 'ok after self-heal' };
          throw new Error('exceed_context_size_error: 9000 > 8960');
        }),
      });

    const executor = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, configuredModelId: 'qwen' });

    // Turn 1: overflow → self-heal → retry succeeds.
    const r1 = await executor.promptTurn('x');
    expect(r1.text).toBe('ok after self-heal');
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(2);
    expect(mocks.evictSessionHost).toHaveBeenCalledTimes(1);

    // Turn 2: overflow, but 8960 is already known → rethrow, NO third rebuild.
    await expect(executor.promptTurn('y')).rejects.toThrow(/9000 > 8960/);
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(2); // unchanged — no rebuild
    expect(mocks.evictSessionHost).toHaveBeenCalledTimes(1);  // unchanged — no re-evict
  });

  it('GATEWAY-08: non-overflow errors are rethrown WITHOUT learning or evicting', async () => {
    setSessionHostGatewayContext({ providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1', configuredModelId: 'qwen' });
    mocks.ensureSessionHost.mockResolvedValueOnce({
      promptTurn: vi.fn(async () => { throw new Error('network down'); }),
    });

    const executor = await sessionHostGateway.ensureSessionHost(IDENTITY);
    await expect(executor.promptTurn('x')).rejects.toThrow(/network down/);

    expect(mocks.evictSessionHost).not.toHaveBeenCalled();
    expect(getLearnedNCtx('lmstudio', 'qwen')).toBeUndefined();
  });
});
