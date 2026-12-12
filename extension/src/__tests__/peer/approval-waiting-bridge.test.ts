/** B3 — the bridge turns `peer:approval-waiting` into a non-aborting working-status reminder. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPeerApprovalGate, initPeerRuntime, resetPeerRuntime } from '../../pi-workflow/peer/runtime.js';
import { wirePeerApprovalBridge } from '../../chat-panel/peer-approval-bridge';
import { PEER_APPROVAL_REMINDER_MS } from '../../pi-workflow/peer/constants.js';

describe('peer approval reminder (no timeout)', () => {
  beforeEach(() => { vi.useFakeTimers(); resetPeerRuntime(); });
  afterEach(() => { vi.useRealTimers(); resetPeerRuntime(); });

  it('sends one reminder with the tool name; the approval stays pending', async () => {
    const sent: Array<{ type?: string; label?: string; working?: boolean }> = [];
    initPeerRuntime();
    wirePeerApprovalBridge((m) => sent.push(m as never));
    const rt = initPeerRuntime();
    const p = rt.bus.deps.approval!.requestApproval({ toolUseId: 'w1', toolName: 'bash', input: {}, tabId: 'tab-w' });
    await vi.advanceTimersByTimeAsync(PEER_APPROVAL_REMINDER_MS + 1);
    const reminders = sent.filter((m) => m.type === 'chat:workingStatus');
    expect(reminders).toHaveLength(1);
    expect(reminders[0]!.label).toContain('Waiting for your approval of bash');
    expect(reminders[0]!.label).toContain('no timeout');
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(getPeerApprovalGate().hasPending('w1')).toBe(true);
    getPeerApprovalGate().resolveApproval('w1', 'approve');
    expect(await p).toMatchObject({ approved: true });
  });

  it('closing the worker tab rejects its pending approval (no hanging promise)', async () => {
    const rt = initPeerRuntime();
    const p = rt.bus.deps.approval!.requestApproval({ toolUseId: 'w2', toolName: 'bash', input: {}, tabId: 'tab-gone' });
    rt.bus.emit('peer:deregistered', { tabId: 'tab-gone' });
    expect(await p).toMatchObject({ approved: false });
  });
});
