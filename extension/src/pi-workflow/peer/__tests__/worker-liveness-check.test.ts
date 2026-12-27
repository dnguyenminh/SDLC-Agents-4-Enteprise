/**
 * User rule (2026-12-24): after the idle window the coordinator side ASKS
 * whether the silent worker is still alive and working, and kills it ONLY
 * when it is not. A worker whose LLM call is still progressing is kept.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
const { runtimeMock } = vi.hoisted(() => ({ runtimeMock: { bus: undefined as unknown } }));
vi.mock('../runtime.js', async (orig) => ({
  ...(await orig<typeof import('../runtime.js')>()),
  peekPeerRuntime: () => (runtimeMock.bus ? { bus: runtimeMock.bus } : undefined),
}));
import { withWorkerWatchdog } from '../dispatch.js';
import { setLivenessProbeForTests, decideFromProbe } from '../worker-watchdog-idle.js';
import { probeWorkerLiveness } from '../../session-host/worker-liveness-probe.js';
import { setProviderContext, resetProviderContext } from '../session-gateway-state.js';
import type { PeerRegistryEntry } from '../types.js';

const peer = { tabId: 'w1', role: 'dev-agent', workspaceRoot: '/ws' } as PeerRegistryEntry;
afterEach(() => {
  delete process.env.SDLC_WORKER_TIMEOUT_MS;
  setLivenessProbeForTests(undefined);
  resetProviderContext();
  vi.unstubAllGlobals();
});

describe('silent worker: ask before kill', () => {
  it('an ACTIVE worker (LLM progressing) is kept past several idle windows and its result arrives', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    let n = 0;
    setLivenessProbeForTests(async () => ({ verdict: 'active', detail: 'processing', progress: String(n++) }));
    const slow = new Promise<string>((r) => setTimeout(() => r('report'), 200)); // ~10 idle windows
    await expect(withWorkerWatchdog(slow, peer)).resolves.toBe('report');
    expect(n).toBeGreaterThan(1);
  });

  it('an IDLE worker (LLM not processing) is killed with the probe reason', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    setLivenessProbeForTests(async () => ({ verdict: 'idle', detail: 'no slot is processing' }));
    const hung = new Promise<string>(() => { /* never settles */ });
    await expect(withWorkerWatchdog(hung, peer)).rejects.toThrow(/WORKER_TIMEOUT.*no slot is processing/);
  });

  it('UNKNOWN (no slot API) gets exactly one grace window, then is killed', () => {
    const state = {};
    expect(decideFromProbe({ verdict: 'unknown', detail: 'cloud' }, state).kill).toBe(false);
    expect(decideFromProbe({ verdict: 'unknown', detail: 'cloud' }, state).kill).toBe(true);
  });
});

describe('the decision is VISIBLE in the coordinator tab and the worker tab', () => {
  it('a keep and a kill each publish a liveness-check block to both tabs', async () => {
    const emit = vi.fn();
    runtimeMock.bus = { emit };
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    const worker = { ...peer, parentTabId: 'coord-tab' } as PeerRegistryEntry;
    let n = 0;
    setLivenessProbeForTests(async () => (n++ === 0
      ? { verdict: 'active', detail: 'LLM is processing (0:7:120)', progress: 'p1' }
      : { verdict: 'idle', detail: 'no slot is processing' }));
    await expect(withWorkerWatchdog(new Promise<string>(() => {}), worker)).rejects.toThrow(/WORKER_TIMEOUT/);
    const ends = emit.mock.calls.map((c) => c[1]).filter((e) => e.event.phase === 'end');
    expect(ends.map((e) => e.tabId).sort()).toEqual(['coord-tab', 'coord-tab', 'w1', 'w1']);
    expect(ends.some((e) => /still alive → kept/.test(e.event.result))).toBe(true);
    expect(ends.some((e) => e.event.isError && /KILLED — no slot is processing/.test(e.event.result))).toBe(true);
    expect(ends.every((e) => e.event.name === 'liveness-check')).toBe(true);
  });
});

describe('LLM server probe (llama-server /slots)', () => {
  /** Stub fetch: `/slots` returns `slots`, everything else 404. */
  function stubSlots(slots: unknown[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/slots')
      ? { ok: true, json: async () => slots } : { ok: false, json: async () => ({}) })));
  }
  it('processing + moved counters ⇒ active; same counters ⇒ idle (stuck)', async () => {
    setProviderContext({ baseUrl: 'http://127.0.0.1:1234/v1', configuredModelId: 'qwen-text' });
    stubSlots([{ id: 0, is_processing: true, id_task: 7, n_decoded: 120 }]);
    const first = await probeWorkerLiveness();
    expect(first.verdict).toBe('active');
    expect((await probeWorkerLiveness(first.progress)).verdict).toBe('idle');
  });
  it('no slot processing ⇒ idle; server down ⇒ unreachable', async () => {
    setProviderContext({ baseUrl: 'http://127.0.0.1:1234/v1' });
    stubSlots([{ id: 0, is_processing: false }]);
    expect((await probeWorkerLiveness()).verdict).toBe('idle');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    expect((await probeWorkerLiveness()).verdict).toBe('unreachable');
  });
});
