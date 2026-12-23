/**
 * Review (c), queued case: turn A must run with ITS OWN abort signal even when a
 * later turn B was enqueued (and replaced the registry's latest controller).
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
vi.mock('../../peer/lifecycle.js', () => ({ notifyPeerUserActivity: vi.fn() }));
vi.mock('../../peer/runtime.js', () => ({ setCurrentTurnImages: vi.fn() }));
vi.mock('../../peer/direct-checker-runtime.js', () => ({ clearTurnAutoDelegated: vi.fn() }));
import { runTurn, type TurnArgs, type TurnRunnerCtx } from '../adapter-turn-runner';
import { TurnAbortRegistry } from '../adapter-turn-abort';

describe('runTurn — queued turns keep their own signal', () => {
  it('turn A receives A\'s signal (not B\'s) and cancel() aborts both', async () => {
    const reg = new TurnAbortRegistry();
    const seen: Array<{ input: string; signal?: AbortSignal }> = [];
    let releaseA!: () => void;
    const gateA = new Promise<void>((r) => { releaseA = r; });
    const ctx = {
      turnInFlight: undefined, pendingTurnImages: undefined, turnCancelReject: undefined,
      get abortController() { return reg.value; }, set abortController(v) { reg.value = v; },
      autoDelegatedTabs: new Set<string>(),
      streamHandler: { setOriginTabId: vi.fn() },
      onEvent: vi.fn(),
      runTurnOnce: vi.fn(async (_s, input: string, _k, _t, signal?: AbortSignal) => {
        seen.push({ input, signal });
        if (input === 'A') await gateA;
      }),
    } as unknown as TurnRunnerCtx;
    const mk = (input: string): TurnArgs => {
      const c = reg.begin('tab-1');
      return { state: {} as never, chatInput: input, ticketKey: 'K', originTabId: 'tab-1', abortSignal: c.signal };
    };
    const a = mk('A');
    const pa = runTurn(ctx, a);
    const b = mk('B'); // enqueued while A runs: replaces the registry's latest controller
    const pb = runTurn(ctx, b);
    await Promise.resolve(); await Promise.resolve();
    expect(seen[0]).toEqual({ input: 'A', signal: a.abortSignal });
    expect(seen[0].signal).not.toBe(b.abortSignal);
    reg.cancel('tab-1');
    expect(a.abortSignal!.aborted).toBe(true);
    expect(b.abortSignal!.aborted).toBe(true);
    releaseA();
    await Promise.allSettled([pa, pb]);
  });
});
