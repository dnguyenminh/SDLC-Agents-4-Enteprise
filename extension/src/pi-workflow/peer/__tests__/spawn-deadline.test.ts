/**
 * SA4E-445 fix #9 — the ABSOLUTE DEADLINE helpers of the blocking delegation.
 *
 * The delegation budget was only checked BETWEEN rounds, so ONE blocking round
 * could overrun the whole 30-minute budget by 10+ minutes (4 waves x 10 min
 * with 8 scopes on a local LLM). The deadline helpers turn the budget into ONE
 * absolute instant that the spawn path can honour.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  DEADLINE_SKIP_REASON,
  deadlineExpired,
  delegationDeadlineAt,
  effectiveWorkerTimeoutMs,
  remainingDeadlineMs,
} from '../spawn-deadline.js';

const BLOCKING_ENV = 'SDLC_BLOCKING_SPAWN_TIMEOUT_MS';

afterEach(() => {
  delete process.env[BLOCKING_ENV];
  vi.useRealTimers();
});

describe('delegation deadline — ONE absolute deadline for the whole delegation', () => {
  it('treats a 0 budget as unlimited (no deadline at all)', () => {
    expect(delegationDeadlineAt(Date.now(), 0)).toBeUndefined();
  });

  it('computes the deadline as startedAt + budgetMs', () => {
    expect(delegationDeadlineAt(1_000, 60_000)).toBe(61_000);
  });

  it('never expires an unlimited deadline', () => {
    expect(deadlineExpired(undefined)).toBe(false);
    expect(remainingDeadlineMs(undefined)).toBe(Number.POSITIVE_INFINITY);
  });

  it('reports an expired deadline as expired with 0 ms left', () => {
    const past = Date.now() - 1_000;
    expect(deadlineExpired(past)).toBe(true);
    expect(remainingDeadlineMs(past)).toBe(0);
  });

  it('is not expired while the deadline is still ahead', () => {
    const ahead = Date.now() + 60_000;
    expect(deadlineExpired(ahead)).toBe(false);
    expect(remainingDeadlineMs(ahead)).toBeGreaterThan(0);
  });

  it('names the delegation budget in the skip reason', () => {
    expect(DEADLINE_SKIP_REASON).toContain('delegation budget');
  });
});

describe('effective worker timeout — the wait is capped by the deadline', () => {
  it('caps the own timeout by the remaining deadline (min of both)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const now = Date.now();
    expect(effectiveWorkerTimeoutMs(5_000, now + 1_000)).toBe(1_000);
    expect(effectiveWorkerTimeoutMs(500, now + 5_000)).toBe(500);
  });

  it('keeps the default blocking timeout when the deadline is unlimited', () => {
    process.env[BLOCKING_ENV] = '600000';
    expect(effectiveWorkerTimeoutMs(undefined, undefined)).toBe(600000);
  });

  it('never waits longer than the deadline, even when the own timeout is unlimited', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    process.env[BLOCKING_ENV] = '0'; // wait forever
    const now = Date.now();
    expect(effectiveWorkerTimeoutMs(undefined, now + 2_000)).toBe(2_000);
  });

  it('never returns 0 (0 would mean "wait forever" in this codebase)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const now = Date.now();
    expect(effectiveWorkerTimeoutMs(5_000, now - 1_000)).toBeGreaterThan(0);
  });
});
