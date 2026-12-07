/**
 * SA4E-445 live `9b9af7b5` (P0) — REPLAY of the context-overflow race.
 *
 * THE MEASURED DEFECT: the user tab learned the REAL window
 * (`n_ctx: 16384`) but only stored it in its own probe state ⇒ the provider
 * context stayed pinned to the stale value ⇒ two workers booted with
 * `nCtxDetected > 16384` ⇒ they got the FULL prompt (69.400 chars — the 42 KB
 * `project_context`) ⇒ `400 exceed_context_size_error` on turn 0.
 *
 * Worker A failed first and healed itself (it learned 16384). Worker B failed
 * 34 ms LATER on the SAME stale 32768 host ⇒ `learnNewNCtx` saw
 * `prev === 16384 === learned` ⇒ `isNew === false` ⇒ B was KILLED instead of
 * healed (the live `DEAD` worker).
 *
 * THE FIX (3 layers):
 *   1. the user tab FEEDS the learned window to the session gateway;
 *   2. the leaf-worker decision matches `isLeafReviewWorker` EXACTLY (a
 *      read-only peer worker is a leaf worker even on a big window);
 *   3. every executor compares the learned window with the window ITS OWN
 *      host was built with ⇒ B heals too (once — a second overflow rethrows).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    ensureSessionHost: vi.fn(async () => ({ promptTurn: vi.fn(async () => ({ text: 'ok' })) })),
    evictSessionHost: vi.fn(),
  },
}));

vi.mock('../session-host/registry.js', () => ({
  ensureSessionHost: (...args: unknown[]) => mocks.ensureSessionHost(...args),
  evictSessionHost: (...args: unknown[]) => mocks.evictSessionHost(...args),
}));

import {
  sessionHostGateway,
  setSessionHostGatewayContext,
  resetSessionHostGatewayContext,
  resetLearnedNCtx,
  getLearnedNCtx,
} from '../peer/session-gateway.js';
import { resolvePromptParts } from '../session-host/create-host-context.js';
import { buildLeafWorkerSystemPrompt } from '../peer/leaf-worker-prompt.js';
import { handleTurnError } from '../pi-workflow-adapter/adapter-session-turn-errors.js';
import type { PeerSessionRequest } from '../peer/types.js';

/** The provider error of the live run (the REAL window is 16384). */
const OVERFLOW = '400 exceed_context_size_error: 11482 > 16384';

/** The identity of one peer worker. */
const IDENTITY: PeerSessionRequest = {
  workspaceRoot: '/ws', providerId: 'lmstudio', configuredModelId: 'qwen',
  role: 'qa-agent', activeAgentId: '', tabId: 'tab-a',
};

describe('bug 3 — the self-heal race between two workers of one round', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionHostGatewayContext();
    resetLearnedNCtx();
    setSessionHostGatewayContext({
      providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1',
      configuredModelId: 'qwen', nCtxDetected: 32768,
    });
  });

  it('TWO workers that overflow on the same stale window BOTH self-heal', async () => {
    let built = 0;
    mocks.ensureSessionHost.mockImplementation(async () => {
      built++;
      const first = built <= 2;
      return { promptTurn: vi.fn(async () => {
        if (first) throw new Error(OVERFLOW);
        return { text: 'ok' };
      }) };
    });
    const a = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, tabId: 'tab-a' });
    const b = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, tabId: 'tab-b' });
    const [ra, rb] = await Promise.all([a.promptTurn('x'), b.promptTurn('y')]);
    expect(ra.text).toBe('ok');
    expect(rb.text).toBe('ok');
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(4);
  });

  it('the rebuild of EACH worker carries the learned REAL window', async () => {
    let built = 0;
    mocks.ensureSessionHost.mockImplementation(async () => {
      built++;
      const first = built <= 2;
      return { promptTurn: vi.fn(async () => {
        if (first) throw new Error(OVERFLOW);
        return { text: 'ok' };
      }) };
    });
    const a = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, tabId: 'tab-a' });
    const b = await sessionHostGateway.ensureSessionHost({ ...IDENTITY, tabId: 'tab-b' });
    await Promise.all([a.promptTurn('x'), b.promptTurn('y')]);
    const rebuilds = mocks.ensureSessionHost.mock.calls.slice(2);
    expect(rebuilds.every((c) => (c[0] as { nCtxDetected?: number }).nCtxDetected === 16384)).toBe(true);
  });

  it('an overflow AFTER the self-heal is rethrown (no second rebuild)', async () => {
    mocks.ensureSessionHost.mockImplementation(async () => ({
      promptTurn: vi.fn(async () => { throw new Error(OVERFLOW); }),
    }));
    const ex = await sessionHostGateway.ensureSessionHost(IDENTITY);
    await expect(ex.promptTurn('x')).rejects.toThrow(/16384/);
    expect(mocks.ensureSessionHost).toHaveBeenCalledTimes(2);
  });
});

describe('bug 3 — the USER tab feeds the learned REAL window to the gateway', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionHostGatewayContext();
    resetLearnedNCtx();
    setSessionHostGatewayContext({
      providerId: 'lmstudio', baseUrl: 'http://localhost:1234/v1',
      configuredModelId: 'qwen', nCtxDetected: 32768,
    });
  });

  it('a user-tab overflow teaches the gateway the REAL window (16384)', async () => {
    const ctx = {
      workspaceRoot: '/ws',
      streamHandler: { setOriginTabId: vi.fn(), emitComplete: vi.fn() },
      contextProbeState: { detectedWindow: undefined, probeDone: false },
      onEvent: vi.fn(),
      retryTurn: vi.fn(async () => true),
    };
    const args = { originTabId: 'tab-user', isRetry: false };
    await handleTurnError(ctx as never, args as never, {} as never, Date.now(), new Error(OVERFLOW));
    expect(getLearnedNCtx('lmstudio', 'qwen')).toBe(16384);
    expect(ctx.retryTurn).toHaveBeenCalled();
  });
});

describe('bug 3 — a read-only peer worker is a LEAF worker on any window', () => {
  it('nCtxDetected 131072 + readOnly still uses the LEAF system prompt', async () => {
    const parts = await resolvePromptParts({
      workspaceRoot: '/ws', providerId: 'lmstudio', role: 'qa-agent',
      isPeerWorker: true, readOnly: true, nCtxDetected: 131072,
    }, { contextWindow: 131072 });
    expect(parts.workspacePrompt).toBe(buildLeafWorkerSystemPrompt('/ws', 'qa-agent'));
    expect(parts.tierPersona).toBeUndefined();
  });

  it('a read-only peer worker WITHOUT a probed window is a leaf worker too', async () => {
    const parts = await resolvePromptParts({
      workspaceRoot: '/ws', providerId: 'lmstudio', role: 'qa-agent',
      isPeerWorker: true, readOnly: true,
    }, {});
    expect(parts.workspacePrompt).toBe(buildLeafWorkerSystemPrompt('/ws', 'qa-agent'));
  });
});
