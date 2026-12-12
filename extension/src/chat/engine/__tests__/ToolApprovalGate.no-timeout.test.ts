/**
 * B3 — ToolApprovalGate with timeoutMs = 0 (NO_APPROVAL_TIMEOUT): waits for
 * the user forever; the reminder is non-aborting and fires once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolApprovalGate } from '../ToolApprovalGate';
import { armApprovalTimers } from '../approval-timers';

describe('ToolApprovalGate — no timeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays pending for 10 minutes and resolves on the user decision', async () => {
    const gate = new ToolApprovalGate({ timeoutMs: 0 });
    const p = gate.requestApproval('t1');
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(gate.hasPending('t1')).toBe(true);
    gate.resolveApproval('t1', 'approve');
    expect(await p).toEqual({ decision: 'approve' });
    expect(gate.getMetrics()).toMatchObject({ totalRequested: 1, totalApproved: 1, totalRejected: 0 });
  });

  it('reminder fires once via onEscalation and does NOT reject', async () => {
    const onEscalation = vi.fn();
    const gate = new ToolApprovalGate({ timeoutMs: 0, warningMs: 1_000, onEscalation });
    gate.requestApproval('t2');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(onEscalation).toHaveBeenCalledTimes(1);
    expect(onEscalation).toHaveBeenCalledWith('t2', 0);
    expect(gate.hasPending('t2')).toBe(true);
  });

  it('no reminder timer when warningMs is 0 (nothing armed at all)', () => {
    const t = armApprovalTimers({ timeoutMs: 0, warningMs: 0, onTimeout: vi.fn(), onEscalation: vi.fn() });
    expect(t.timer).toBeUndefined();
    expect(t.warningTimer).toBeUndefined();
  });

  it('retry path still works and dispose still rejects (teardown, not timeout)', async () => {
    const gate = new ToolApprovalGate({ timeoutMs: 0 });
    const first = gate.requestApproval('t3');
    gate.resolveApproval('t3', 'reject');
    await first;
    const retry = gate.retryApproval('t3');
    expect(retry).not.toBeNull();
    gate.dispose();
    expect(await retry).toEqual({ decision: 'reject', reason: 'dispose' });
  });

  it('a positive timeout keeps the legacy auto-reject', async () => {
    const gate = new ToolApprovalGate({ timeoutMs: 1_000 });
    const p = gate.requestApproval('t4');
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await p).toEqual({ decision: 'reject', reason: 'timeout' });
  });
});
