/**
 * SA4E-445 D1/D4 — the worker REALLY stops, and the watchdog has a heartbeat.
 *
 * UAT (2026-11-26): the watchdog rejected the promise but the worker kept
 * running for ~3 hours (T4: timeout 12:04:25 → last tool 14:57:03), and it
 * was killed while it was WORKING (the old watchdog was a plain wall-clock
 * timer for the WHOLE turn, so T4 died 20m30s after its turn started, while
 * its last tool call was 12:01:20 and the next blocking spawn only began at
 * 12:04:59 — 34 s after the kill).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { withWorkerWatchdog, workerWatchdogMs, createWatchdogActivity } from '../worker-watchdog.js';
import { markPeerStopped, isPeerStopped, clearPeerStopped, resetPeerStopped, peerStopReason } from '../peer-stop.js';
import { runWorkerWorkLoop } from '../worker-work-loop.js';
import type { PeerRegistryEntry } from '../types.js';

const peer = { tabId: 'w1', role: 'dev-agent', workspaceRoot: '/ws' } as PeerRegistryEntry;

afterEach(() => {
  delete process.env.SDLC_WORKER_TIMEOUT_MS;
  resetPeerStopped();
});

describe('D1 — stop flag', () => {
  it('marks, reads and clears a stopped tab', () => {
    expect(isPeerStopped('w1')).toBe(false);
    markPeerStopped('w1', 'timeout');
    expect(isPeerStopped('w1')).toBe(true);
    expect(peerStopReason('w1')).toBe('timeout');
    clearPeerStopped('w1');
    expect(isPeerStopped('w1')).toBe(false);
  });
});

describe('D4 — the watchdog is IDLE-based (heartbeat), not wall-clock', () => {
  it('defaults to 20 minutes and honors env override / 0 = disabled', () => {
    expect(workerWatchdogMs()).toBe(20 * 60 * 1000);
    process.env.SDLC_WORKER_TIMEOUT_MS = '5000';
    expect(workerWatchdogMs()).toBe(5000);
    process.env.SDLC_WORKER_TIMEOUT_MS = '0';
    expect(workerWatchdogMs()).toBe(0);
  });

  it('returns the result when the turn settles before the timeout', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '1000';
    await expect(withWorkerWatchdog(Promise.resolve('ok'), peer)).resolves.toBe('ok');
  });

  it('rejects with WORKER_TIMEOUT when the turn hangs (and marks the tab stopped)', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    const hung = new Promise<string>(() => { /* never settles */ });
    await expect(withWorkerWatchdog(hung, peer)).rejects.toThrow(/WORKER_TIMEOUT/);
    expect(isPeerStopped('w1')).toBe(true);
    expect(peerStopReason('w1')).toBe('timeout');
  });

  it('is a no-op passthrough when disabled (0)', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '0';
    await expect(withWorkerWatchdog(Promise.resolve('ok'), peer)).resolves.toBe('ok');
  });

  it('does NOT fire while the worker keeps sending heartbeats', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '40';
    const activity = createWatchdogActivity();
    let alive = true;
    const heartbeat = setInterval(() => { if (alive) activity.mark(); }, 10);
    const hung = new Promise<string>(() => { /* never settles */ });
    const raced = withWorkerWatchdog(hung, peer, activity);
    await new Promise((r) => setTimeout(r, 150));
    alive = false;
    clearInterval(heartbeat);
    // The turn is still running — the watchdog did not kill a working worker.
    let settled = false;
    void raced.then(() => { settled = true; }, () => { settled = true; });
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    expect(isPeerStopped('w1')).toBe(false);
  });

  it('does NOT fire while a tool call is in flight (the worker is working)', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '30';
    const activity = createWatchdogActivity();
    activity.toolStart();
    const hung = new Promise<string>(() => { /* never settles */ });
    let settled = false;
    void withWorkerWatchdog(hung, peer, activity).then(() => { settled = true; }, () => { settled = true; });
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
    expect(isPeerStopped('w1')).toBe(false);
  });
});

describe('D1 — the worker work loop stops when the tab is stopped', () => {
  it('does not start another continuation turn', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'partial', toolCalls: [{ name: 'read' }] }));
    const host = { promptTurn } as unknown as Parameters<typeof runWorkerWorkLoop>[0];
    // The tab was already stopped (watchdog timeout / user cancel) when the
    // loop got the turn result — NO continuation may be started.
    const result = await runWorkerWorkLoop(
      host,
      { text: 'partial', toolCalls: [{ name: 'read' }] },
      { turnOrigin: 'peer' },
      undefined,
      undefined,
      { sessionId: 'w1', workspaceRoot: '/ws', shouldStop: () => true },
    );
    expect(promptTurn).not.toHaveBeenCalled();
    expect(result.text).toBe('partial');
  });

  it('stops the synthesis turn as well', async () => {
    const promptTurn = vi.fn(async () => ({ text: '', toolCalls: [] }));
    const host = { promptTurn } as unknown as Parameters<typeof runWorkerWorkLoop>[0];
    await runWorkerWorkLoop(
      host,
      { text: '', toolCalls: [] },
      { turnOrigin: 'peer' },
      undefined,
      undefined,
      { sessionId: 'w1', workspaceRoot: '/ws', shouldStop: () => true },
    );
    expect(promptTurn).not.toHaveBeenCalled();
  });

  it('stops as soon as the flag is raised during the turn (no further turn)', async () => {
    let stopped = false;
    const promptTurn = vi.fn(async () => {
      stopped = true; // the watchdog fired while this turn was running
      return { text: 'still working', toolCalls: [{ name: 'read' }] };
    });
    const host = { promptTurn } as unknown as Parameters<typeof runWorkerWorkLoop>[0];
    const result = await runWorkerWorkLoop(
      host,
      { text: 'partial', toolCalls: [{ name: 'read' }] },
      { turnOrigin: 'peer' },
      undefined,
      undefined,
      { sessionId: 'w1', workspaceRoot: '/ws', shouldStop: () => stopped },
    );
    // Exactly ONE continuation ran; the loop stopped right after it.
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(result.text).toContain('still working');
  });
});
