/**
 * SA4E-445 Bug #2 item 3 — reverse-request. A worker whose circuit breaker
 * trips (doom loop / truncation loop) must proactively ask its coordinator for
 * help BEFORE the abort settles, instead of dying silently.
 *
 * SA4E-445 D7 (UAT 2026-11-26): the plea was sent as a PEER TASK → it opened
 * a NEW turn in the coordinator ("Task from unknown … no action"), burning its
 * context on a message that needs no answer. The plea is now a NOTIFICATION:
 * a `peer:progress` event (UI status) + the pair thread (audit trail). It
 * NEVER creates a task and NEVER opens a turn in the coordinator. When the
 * parent tab is gone the plea is dropped with a log line.
 */
import { describe, it, expect } from 'vitest';
import { buildLoopHelpMessage, requestCoordinatorHelp } from '../dispatch.js';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../../__tests__/peer/helpers.js';
import { normalizedPairKey } from '../threads.js';
import type { PeerRegistryEntry } from '../types.js';
import type { ToolLiveEvent } from '../../pi-event-mapper.js';
import { PEER_MESSAGE_MAX_CHARS } from '../constants.js';

const worker = {
  tabId: 'worker-1',
  role: 'dev-agent',
  parentTabId: 'coordinator-1',
  spawnedByPeer: true,
} as PeerRegistryEntry;

const tripEnd: ToolLiveEvent = {
  phase: 'end',
  id: 'circuit-breaker-1',
  name: 'circuit-breaker',
  isError: true,
  result: "Turn aborted by Circuit Breaker: Model repeated failing tool call 'read' with identical arguments.",
};

describe('buildLoopHelpMessage — the worker plea', () => {
  it('names the role, the offending tool, and carries the trip detail', () => {
    const msg = buildLoopHelpMessage(worker, tripEnd);
    expect(msg).toContain('[WORKER_LOOP]');
    expect(msg).toContain('dev-agent');
    expect(msg).toContain("'read'");
    expect(msg).toContain('clarify the task');
    expect(msg).toContain('repeated failing tool call');
  });

  it('is bounded to the peer message cap', () => {
    const huge = 'x'.repeat(PEER_MESSAGE_MAX_CHARS + 500);
    const msg = buildLoopHelpMessage(worker, { ...tripEnd, result: huge });
    expect(msg.length).toBe(PEER_MESSAGE_MAX_CHARS);
  });

  it('falls back to an unknown tool when args are missing', () => {
    const msg = buildLoopHelpMessage(worker, { ...tripEnd, args: undefined });
    expect(msg).toContain("'unknown'");
  });
});

describe('requestCoordinatorHelp — the plea is a NOTIFICATION (D7)', () => {
  it('notifies the parent without creating a task (no new coordinator turn)', () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: TAB_A }));
    const progress: Array<{ tabId: string; message: string }> = [];
    h.bus.on('peer:progress', (e) => progress.push(e as never));

    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, tripEnd);

    // NO task ⇒ NO new turn in the coordinator (the UAT bug).
    expect(h.tasks.latestActiveTaskId(TAB_B, TAB_A)).toBeUndefined();
    // The plea reached the parent as a status notification.
    expect(progress).toHaveLength(1);
    expect(progress[0]!.tabId).toBe(TAB_A);
    expect(progress[0]!.message).toContain('[WORKER_LOOP]');
    // The thread keeps the audit trail.
    const thread = h.threads.snapshot(normalizedPairKey(TAB_B, TAB_A));
    expect(thread).toHaveLength(1);
    expect(thread[0]!.content).toContain('[WORKER_LOOP]');
  });

  it('does nothing when the event is not a circuit-breaker end', () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: TAB_A }));
    const progress: unknown[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));
    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, { ...tripEnd, phase: 'start' });
    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, { ...tripEnd, name: 'write' });
    expect(progress).toHaveLength(0);
  });

  it('does nothing when the worker has no parent (top-level peer)', () => {
    const h = makeHarness();
    h.registry.register(TAB_B, metaFor(TAB_B));
    const progress: unknown[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));
    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, tripEnd);
    expect(progress).toHaveLength(0);
  });

  it('drops the plea (log only) when the parent tab is gone', () => {
    const h = makeHarness();
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: 'gone-tab' }));
    const progress: unknown[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));
    expect(() => requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, tripEnd)).not.toThrow();
    expect(progress).toHaveLength(0);
    expect(h.tasks.latestActiveTaskId(TAB_B, 'gone-tab')).toBeUndefined();
  });
});