/**
 * SA4E-445: user-cancel signal. When a worker tab is cancelled, the coordinator
 * must see a clear CANCELLED category (not UNKNOWN / a partial completion).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { markPeerCancelled, isPeerCancelled, clearPeerCancelled, resetPeerCancelled } from '../peer-cancel.js';
import { classifyFailure, categorySummary, retryGuidance, isCircuitBreaker } from '../failure-category.js';

afterEach(() => { resetPeerCancelled(); });

describe('peer-cancel signal', () => {
  it('marks, reads and clears a tab cancel', () => {
    expect(isPeerCancelled('w1')).toBe(false);
    markPeerCancelled('w1');
    expect(isPeerCancelled('w1')).toBe(true);
    clearPeerCancelled('w1');
    expect(isPeerCancelled('w1')).toBe(false);
  });

  it('reset clears all marks', () => {
    markPeerCancelled('a'); markPeerCancelled('b');
    resetPeerCancelled();
    expect(isPeerCancelled('a')).toBe(false);
    expect(isPeerCancelled('b')).toBe(false);
  });
});

describe('CANCELLED category', () => {
  it('classifies WORKER_CANCELLED as CANCELLED (not a circuit breaker)', () => {
    const raw = 'WORKER_CANCELLED: worker cancelled by user';
    expect(classifyFailure(raw)).toBe('CANCELLED');
    expect(isCircuitBreaker('CANCELLED')).toBe(false);
    expect(categorySummary('CANCELLED')).toContain('cancelled by the user');
    expect(retryGuidance('CANCELLED')).toContain('DO NOT RETRY UNCHANGED');
  });

  it('is idempotent on an already-curated CANCELLED message', () => {
    const curated = 'Peer task failed in w1: CANCELLED — worker was cancelled by the user …';
    expect(classifyFailure(curated)).toBe('CANCELLED');
  });
});