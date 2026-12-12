/**
 * SA4E-445: worker-turn watchdog (deadlock breaker) + WORKER_TIMEOUT category.
 * A hung worker turn (no reject) must be aborted so the coordinator unblocks
 * and the LLM server frees the stuck request — never wedge the whole session.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { withWorkerWatchdog, workerWatchdogMs } from '../dispatch.js';
import { classifyFailure, categorySummary, retryGuidance, isCircuitBreaker } from '../failure-category.js';
import type { PeerRegistryEntry } from '../types.js';

const peer = { tabId: 'w1', role: 'dev-agent', workspaceRoot: '/ws' } as PeerRegistryEntry;

afterEach(() => { delete process.env.SDLC_WORKER_TIMEOUT_MS; });

describe('worker watchdog', () => {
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

  it('rejects with WORKER_TIMEOUT when the turn hangs (and aborts the host)', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    const hung = new Promise<string>(() => { /* never settles */ });
    await expect(withWorkerWatchdog(hung, peer)).rejects.toThrow(/WORKER_TIMEOUT/);
  });

  it('is a no-op passthrough when disabled (0)', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '0';
    await expect(withWorkerWatchdog(Promise.resolve('ok'), peer)).resolves.toBe('ok');
  });
});

describe('WORKER_TIMEOUT category', () => {
  it('classifies and summarizes as a non-circuit-breaker timeout', () => {
    const raw = 'WORKER_TIMEOUT: worker w1 exceeded 1200s with no progress';
    expect(classifyFailure(raw)).toBe('WORKER_TIMEOUT');
    expect(isCircuitBreaker('WORKER_TIMEOUT')).toBe(false);
    expect(categorySummary('WORKER_TIMEOUT')).toContain('watchdog');
    expect(retryGuidance('WORKER_TIMEOUT')).toContain('NARROWING THE TASK');
  });

  it('is idempotent on an already-curated message', () => {
    const curated = 'Peer task failed in w1: WORKER_TIMEOUT — worker turn exceeded the wall-clock watchdog …';
    expect(classifyFailure(curated)).toBe('WORKER_TIMEOUT');
  });
});