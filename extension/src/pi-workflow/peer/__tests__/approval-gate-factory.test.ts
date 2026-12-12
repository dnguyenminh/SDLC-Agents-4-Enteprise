/** B3 — peer approval gate factory: no auto-reject, reminder event, tab-close rejection. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPeerApprovalGate } from '../approval-gate-factory';
import { PEER_APPROVAL_REMINDER_MS, PEER_APPROVAL_TIMEOUT_MS } from '../constants';

describe('createPeerApprovalGate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('constants: no timeout, 60s reminder', () => {
    expect(PEER_APPROVAL_TIMEOUT_MS).toBe(0);
    expect(PEER_APPROVAL_REMINDER_MS).toBe(60_000);
  });

  it('emits ONE waiting event with tool name + tab and keeps the approval pending', async () => {
    const emit = vi.fn();
    const h = createPeerApprovalGate(emit);
    h.gate.requestApproval('u1');
    h.trackPending({ toolUseId: 'u1', toolName: 'bash', tabId: 'tab-a' });
    await vi.advanceTimersByTimeAsync(PEER_APPROVAL_REMINDER_MS * 5);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({ toolUseId: 'u1', toolName: 'bash', tabId: 'tab-a' });
    expect(h.gate.hasPending('u1')).toBe(true);
  });

  it('resolved approvals produce no reminder', async () => {
    const emit = vi.fn();
    const h = createPeerApprovalGate(emit);
    h.gate.requestApproval('u2');
    h.trackPending({ toolUseId: 'u2', toolName: 'bash', tabId: 'tab-a' });
    h.gate.resolveApproval('u2', 'approve');
    await vi.advanceTimersByTimeAsync(PEER_APPROVAL_REMINDER_MS * 2);
    expect(emit).not.toHaveBeenCalled();
  });

  it('rejectForTab rejects only that tab’s pending approvals', async () => {
    const h = createPeerApprovalGate(vi.fn());
    const a = h.gate.requestApproval('a1');
    const b = h.gate.requestApproval('b1');
    h.trackPending({ toolUseId: 'a1', toolName: 'bash', tabId: 'A' });
    h.trackPending({ toolUseId: 'b1', toolName: 'bash', tabId: 'B' });
    h.rejectForTab('A');
    expect(await a).toMatchObject({ decision: 'reject' });
    expect(h.gate.hasPending('b1')).toBe(true);
    h.gate.resolveApproval('b1', 'approve');
    expect(await b).toEqual({ decision: 'approve' });
  });
});
