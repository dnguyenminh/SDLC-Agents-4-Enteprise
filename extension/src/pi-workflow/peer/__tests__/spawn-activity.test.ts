/**
 * SA4E-445 — Unit tests for the sub-agent ACTIVITY registry.
 *
 * The registry is the host-owned state that lets the parent see WHICH action
 * types its sub-agents perform and HOW MANY in total (the live block below the
 * spawn tool call). Covered here:
 *  - register ⇒ an empty snapshot with the parent tab + the spawn tool-call id;
 *  - record ⇒ the per-action count, the per-agent total and the aggregate total;
 *  - an unknown child ⇒ undefined (no block is anchored to it);
 *  - a SECOND registration for the same tool-call id ADDS the agents;
 *  - the memory caps hold (the top counts win, the TOTAL never shrinks);
 *  - resetSpawnActivities() clears every tracked spawn.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import {
  MAX_ACTION_NAMES_PER_AGENT,
  MAX_TRACKED_SPAWNS,
  getSpawnActivity,
  recordSpawnAction,
  registerSpawnActivity,
  resetSpawnActivities,
} from '../spawn-activity-registry.js';

describe('SA4E-445 spawn activity registry', () => {
  beforeEach(() => {
    resetSpawnActivities();
  });

  it('registers a child and exposes an empty snapshot for the spawn', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent', title: 'Feature Dev' }],
    });

    const snapshot = getSpawnActivity('call-1');
    expect(snapshot).toBeDefined();
    expect(snapshot?.parentTabId).toBe('parent-tab');
    expect(snapshot?.spawnToolCallId).toBe('call-1');
    expect(snapshot?.total).toBe(0);
    expect(snapshot?.agents).toHaveLength(1);
    expect(snapshot?.agents[0]).toMatchObject({ tabId: 'child-1', role: 'dev-agent', title: 'Feature Dev', total: 0 });
    expect(snapshot?.agents[0].actions).toEqual([]);
  });

  it('counts the action types per agent, the agent total and the aggregate total', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent', title: 'Feature Dev' }],
    });

    recordSpawnAction('child-1', 'read');
    recordSpawnAction('child-1', 'read');
    recordSpawnAction('child-1', 'grep');
    const snapshot = recordSpawnAction('child-1', 'read');

    expect(snapshot?.total).toBe(4);
    expect(snapshot?.agents[0].total).toBe(4);
    // Sorted by count desc, then name asc.
    expect(snapshot?.agents[0].actions).toEqual([
      { name: 'read', count: 3 },
      { name: 'grep', count: 1 },
    ]);
  });

  it('returns undefined for a child that no spawn tool owns', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent' }],
    });

    expect(recordSpawnAction('stranger-tab', 'read')).toBeUndefined();
    expect(getSpawnActivity('call-unknown')).toBeUndefined();
  });

  it('ADDS the agents of a second registration for the same tool-call id', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent', title: 'Dev' }],
    });
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-2', role: 'qa-agent', title: 'QA' }],
    });

    const snapshot = getSpawnActivity('call-1');
    expect(snapshot?.agents.map((a) => a.tabId)).toEqual(['child-1', 'child-2']);
  });

  it('is idempotent for the SAME child (a repeated registration changes nothing)', () => {
    const reg = {
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent', title: 'Dev' }],
    };
    registerSpawnActivity(reg);
    registerSpawnActivity(reg);

    expect(getSpawnActivity('call-1')?.agents).toHaveLength(1);
  });

  it('keeps the top action names when the per-agent cap is reached (the TOTAL never shrinks)', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent' }],
    });
    for (let i = 0; i < MAX_ACTION_NAMES_PER_AGENT; i++) {
      recordSpawnAction('child-1', `tool-${i}`);
    }
    // The cap is reached — a new name evicts the smallest count, NOT the total.
    recordSpawnAction('child-1', 'read');
    const snapshot = recordSpawnAction('child-1', 'read');

    expect(snapshot?.agents[0].actions).toHaveLength(MAX_ACTION_NAMES_PER_AGENT);
    expect(snapshot?.agents[0].total).toBe(MAX_ACTION_NAMES_PER_AGENT + 2);
    expect(snapshot?.total).toBe(MAX_ACTION_NAMES_PER_AGENT + 2);
    expect(snapshot?.agents[0].actions[0]).toEqual({ name: 'read', count: 2 });
  });

  it('evicts the oldest spawn when the tracked-spawn cap is reached', () => {
    for (let i = 0; i < MAX_TRACKED_SPAWNS; i++) {
      registerSpawnActivity({
        spawnToolCallId: `call-${i}`,
        parentTabId: 'parent-tab',
        agents: [{ tabId: `child-${i}`, role: 'dev-agent' }],
      });
    }
    registerSpawnActivity({
      spawnToolCallId: 'call-new',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-new', role: 'dev-agent' }],
    });

    expect(getSpawnActivity('call-0')).toBeUndefined();
    expect(getSpawnActivity('call-new')).toBeDefined();
  });

  it('resetSpawnActivities() clears every tracked spawn', () => {
    registerSpawnActivity({
      spawnToolCallId: 'call-1',
      parentTabId: 'parent-tab',
      agents: [{ tabId: 'child-1', role: 'dev-agent' }],
    });
    recordSpawnAction('child-1', 'read');

    resetSpawnActivities();

    expect(getSpawnActivity('call-1')).toBeUndefined();
    expect(recordSpawnAction('child-1', 'read')).toBeUndefined();
  });
});
