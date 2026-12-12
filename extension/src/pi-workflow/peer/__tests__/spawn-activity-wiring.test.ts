/**
 * SA4E-445 — the spawn tools must pass their TOOL-CALL ID through, so the
 * parent's live sub-agent activity block can be anchored BELOW the right spawn
 * tool call.
 *
 * Covered against the REAL peer bus (no network, no model calls):
 *  - `peer_spawn_tab` registers its child under the tool-call id;
 *  - `peer_spawn_parallel` (blocking) registers EVERY worker under that id;
 *  - `peer_spawn_parallel` (async) registers its worker under that id;
 *  - a spawn WITHOUT a tool-call id registers nothing (the tool may be invoked
 *    programmatically — there is no tool block to anchor a block to).
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool, buildPeerSpawnParallelTool } from '../tab-tools.js';
import { getSpawnActivity, resetSpawnActivities } from '../spawn-activity-registry.js';

describe('SA4E-445 spawn activity wiring', () => {
  beforeEach(() => {
    resetSpawnActivities();
  });

  it('registers the child of peer_spawn_tab under the tool-call id', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnTabTool(TAB_A, h.bus).execute('call-single', { role: 'dev-agent', title: 'Feature Dev' });

    const snapshot = getSpawnActivity('call-single');
    expect(snapshot).toBeDefined();
    expect(snapshot?.parentTabId).toBe(TAB_A);
    expect(snapshot?.agents).toHaveLength(1);
    expect(snapshot?.agents[0]).toMatchObject({ role: 'dev-agent', title: 'Feature Dev' });
  });

  it('registers EVERY worker of the blocking peer_spawn_parallel under the tool-call id', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('call-parallel', {
      workers: [
        { role: 'dev-agent', task: 'Write auth service', title: 'Dev Auth', headless: true },
        { role: 'qa-agent', task: 'Write auth tests', title: 'QA Auth', headless: true },
      ],
    });

    const snapshot = getSpawnActivity('call-parallel');
    expect(snapshot).toBeDefined();
    expect(snapshot?.parentTabId).toBe(TAB_A);
    expect(snapshot?.agents.map((a) => a.role)).toEqual(['dev-agent', 'qa-agent']);
  });

  it('registers the worker of the ASYNC peer_spawn_parallel under the tool-call id', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('call-async', {
      async: true,
      workers: [{ role: 'sa-agent', task: 'Review the design', title: 'SA Review' }],
    });

    const snapshot = getSpawnActivity('call-async');
    expect(snapshot).toBeDefined();
    expect(snapshot?.agents.map((a) => a.role)).toEqual(['sa-agent']);
  });

  it('registers NOTHING when the spawn has no tool-call id', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnTabTool(TAB_A, h.bus).execute('', { role: 'dev-agent', title: 'Feature Dev' });

    expect(getSpawnActivity('')).toBeUndefined();
  });
});
