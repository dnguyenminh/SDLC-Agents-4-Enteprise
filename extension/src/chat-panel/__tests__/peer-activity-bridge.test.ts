/**
 * SA4E-445 — Unit tests for the peer ACTIVITY bridge.
 *
 * The bridge turns a worker's live tool activity into the parent's
 * "sub-agent activity" summary (the block BELOW the spawn tool call). Covered:
 *  - the snapshot is forwarded with the PARENT tab id (not the worker tab id);
 *  - an unknown child forwards NOTHING (there is no block to anchor it to);
 *  - the `end` phase of a tool call does NOT double-count it.
 */
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { initPeerRuntime, resetPeerRuntime } from '../../pi-workflow/peer/runtime';
import { registerSpawnActivity, resetSpawnActivities } from '../../pi-workflow/peer/spawn-activity-registry';
import { wirePeerActivityBridge } from '../peer-activity-bridge';
import type { ChatExtToWebviewMessage } from '../message-protocol';

/** The tool-live event of ONE worker tool call. */
function toolLive(tabId: string, phase: 'start' | 'end', name: string) {
  return { tabId, event: { phase, id: 'tc-1', name } };
}

describe('SA4E-445 peer activity bridge', () => {
  let sent: ChatExtToWebviewMessage[];

  beforeEach(() => {
    resetSpawnActivities();
    resetPeerRuntime();
    sent = [];
  });

  afterEach(() => {
    resetPeerRuntime();
    resetSpawnActivities();
  });

  it('forwards the snapshot with the PARENT tab id and the counted action names', () => {
    const runtime = initPeerRuntime();
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-tab', role: 'dev-agent', title: 'Feature Dev' }],
    });
    wirePeerActivityBridge((msg) => sent.push(msg));

    runtime.bus.emit('peer:tool-live', toolLive('child-tab', 'start', 'read'));

    expect(sent).toHaveLength(1);
    const msg = sent[0] as Extract<ChatExtToWebviewMessage, { type: 'chat:peerActivity' }>;
    expect(msg.type).toBe('chat:peerActivity');
    expect(msg.tabId).toBe('parent-tab');
    expect(msg.spawnToolCallId).toBe('call-1');
    expect(msg.total).toBe(1);
    expect(msg.agents[0]).toMatchObject({ tabId: 'child-tab', role: 'dev-agent', title: 'Feature Dev', total: 1 });
    expect(msg.agents[0].actions).toEqual([{ name: 'read', count: 1 }]);
  });

  it('does NOT forward for a child that was never spawned', () => {
    const runtime = initPeerRuntime();
    wirePeerActivityBridge((msg) => sent.push(msg));

    runtime.bus.emit('peer:tool-live', toolLive('stranger-tab', 'start', 'read'));

    expect(sent).toHaveLength(0);
  });

  it('does NOT double-count the end phase of the same tool call', () => {
    const runtime = initPeerRuntime();
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-tab', role: 'dev-agent' }],
    });
    wirePeerActivityBridge((msg) => sent.push(msg));

    runtime.bus.emit('peer:tool-live', toolLive('child-tab', 'start', 'read'));
    runtime.bus.emit('peer:tool-live', toolLive('child-tab', 'end', 'read'));

    expect(sent).toHaveLength(1);
    const msg = sent[0] as Extract<ChatExtToWebviewMessage, { type: 'chat:peerActivity' }>;
    expect(msg.total).toBe(1);
    expect(msg.agents[0].total).toBe(1);
    expect(msg.agents[0].actions).toEqual([{ name: 'read', count: 1 }]);
  });
});
