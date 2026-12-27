/**
 * SA4E-454 dot 8 — Mục 3 (P0): the worker tab's live context sink must reach
 * the captured provider context. Before the fix, `ensurePeerRuntimeForTab`
 * captured the context WITHOUT `onContextUsage` and the later
 * `setSessionHostGatewayContext({... onContextUsage})` was a dead no-op
 * (first-winner guard) ⇒ `session-gateway.ts` never attached it ⇒ every
 * worker tab's gauge stayed at 0 during Turn 1.
 *
 * These tests call the REAL `wirePeerSession` — `setSessionHostGatewayContext`
 * is NOT mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { wirePeerSession } from '../peer-approval.js';
import { onPeerContext, resetPeerRuntime } from '../../peer/runtime.js';
import {
  getSessionHostGatewayContext,
  resetSessionHostGatewayContext,
} from '../../peer/session-gateway.js';
import { setProviderContext } from '../../peer/session-gateway-state.js';
import type { SessionHostOptions } from '../types.js';

const opts = (over: Record<string, unknown>): SessionHostOptions => ({
  tabId: 'coord-1',
  workspaceRoot: '/mock/ws',
  ...over,
} as SessionHostOptions);

describe('SA4E-454 dot 8 — wirePeerSession → gateway context → peer:context', () => {
  beforeEach(() => {
    resetPeerRuntime();
    resetSessionHostGatewayContext();
  });

  it('wirePeerSession with onContextUsage → gateway context carries a FUNCTION (was undefined)', () => {
    wirePeerSession(opts({ onContextUsage: vi.fn() }), 'openai');
    const ctx = getSessionHostGatewayContext();
    expect(ctx).toBeTruthy();
    expect(typeof ctx!.onContextUsage).toBe('function');
  });

  it('the captured sink emits peer:context with the worker tab payload on the PeerBus', () => {
    wirePeerSession(opts({ onContextUsage: vi.fn() }), 'openai');
    const events: Array<{ tabId: string; tokenCount: number; maxTokens: number }> = [];
    onPeerContext((e) => events.push(e));
    getSessionHostGatewayContext()!.onContextUsage!('worker-tab-1', 27375, 128000);
    expect(events).toEqual([{ tabId: 'worker-tab-1', tokenCount: 27375, maxTokens: 128000 }]);
  });

  it('a later host fills onContextUsage WITHOUT overwriting baseUrl/apiKey (first-winner kept)', () => {
    setProviderContext({ providerId: 'openai', baseUrl: 'http://host1', apiKey: 'key1' });
    const sink = vi.fn();
    setProviderContext({ providerId: 'openai', baseUrl: 'http://evil', apiKey: 'evil', onContextUsage: sink });
    const ctx = getSessionHostGatewayContext()!;
    expect(ctx.baseUrl).toBe('http://host1'); // first-winner: NOT overwritten
    expect(ctx.apiKey).toBe('key1');
    expect(ctx.onContextUsage).toBe(sink); // the missing sink IS filled in
  });

  it('a context that already has onContextUsage is never replaced', () => {
    const first = vi.fn();
    const second = vi.fn();
    setProviderContext({ baseUrl: 'http://host1', onContextUsage: first });
    setProviderContext({ baseUrl: 'http://host2', onContextUsage: second });
    expect(getSessionHostGatewayContext()!.onContextUsage).toBe(first);
  });
});
