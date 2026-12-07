/**
 * SA4E-445 item 3 — peer tool loadout follows the EXPLICIT peer-worker flag.
 *
 * Regression for the old heuristic `tabId.length > 20` which false-positived
 * on the user's coordinator tab (also a UUID) and stripped peer_spawn_* from
 * the coordinator on 16K — the very tab that needs to divide work.
 */
import { describe, it, expect } from 'vitest';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget';
import { getSessionToolLoadout, buildSessionLoadout } from '../loadout';
import { PEER_TOOL_NAMES, getMaxPeerDepth } from '../../peer/constants';

const PEER_SPAWN_TOOLS = ['peer_spawn_tab', 'peer_spawn_parallel', 'peer_close_tab'];

const budget16k: ContextBudget = {
  nCtx: 16384,
  reserveOutput: 2000,
  safetyMargin: 1311,
  staticBudget: 9151,
  historyBudget: 3922,
};

const budget128k: ContextBudget = {
  nCtx: 128000,
  reserveOutput: 8000,
  safetyMargin: 10240,
  staticBudget: 71680,
  historyBudget: 38080,
};

function expectNoPeerTools(names: string[]): void {
  for (const name of PEER_TOOL_NAMES) expect(names).not.toContain(name);
}

describe('SA4E-445 item 3 — peer tool loadout by explicit isPeerWorker', () => {
  it('coordinator on 16K small tier KEEPS peer_spawn_* (regression: heuristic stripped them)', () => {
    const names = getSessionToolLoadout('/ws', { isSmallTier: true });
    for (const tool of PEER_SPAWN_TOOLS) expect(names).toContain(tool);
  });

  it('coordinator on large tier keeps the full peer tool set', () => {
    const names = getSessionToolLoadout('/ws', { isSmallTier: false });
    for (const tool of PEER_TOOL_NAMES) expect(names).toContain(tool);
  });

  it('peer worker on a LARGE tier BELOW max depth KEEPS peer tools (recursive delegation)', () => {
    const names = getSessionToolLoadout('/ws', { isSmallTier: false, isPeerWorker: true, depth: 1 });
    for (const tool of PEER_TOOL_NAMES) expect(names).toContain(tool);
  });

  it('SA4E-445 Z1: a peer worker on the 16K tier is a LEAF — NO peer tools', () => {
    // Z1 measured on the real transcript: the 9 peer_* tools cost 14.372 chars
    // of schemas + 3.388 chars of <rules> on a window with ~2.000 free tokens.
    const names = getSessionToolLoadout('/ws', { isSmallTier: true, isPeerWorker: true, depth: 1 });
    expectNoPeerTools(names);
  });

  it('peer worker AT max depth is a LEAF — NO peer tools (bounded recursion)', () => {
    for (const isSmallTier of [true, false]) {
      const names = getSessionToolLoadout('/ws', { isSmallTier, isPeerWorker: true, depth: getMaxPeerDepth() });
      expectNoPeerTools(names);
    }
  });

  it('buildSessionLoadout forwards the explicit flag (coordinator 16K keeps spawn tools)', async () => {
    const built = await buildSessionLoadout(budget16k, {
      workspaceRoot: '/ws',
      providerId: 'lmstudio',
      nCtxDetected: 16384,
    });
    for (const tool of PEER_SPAWN_TOOLS) expect(built.baseTools).toContain(tool);
  });

  it('buildSessionLoadout: peer worker below max depth keeps spawn tools (recursive, large tier)', async () => {
    const built = await buildSessionLoadout(budget128k, {
      workspaceRoot: '/ws',
      providerId: 'lmstudio',
      nCtxDetected: 128000,
      isPeerWorker: true,
      depth: 1,
    });
    for (const tool of PEER_SPAWN_TOOLS) expect(built.baseTools).toContain(tool);
  });

  it('SA4E-445 Z1: buildSessionLoadout on 16K makes the peer worker a LEAF (no spawn tools)', async () => {
    const built = await buildSessionLoadout(budget16k, {
      workspaceRoot: '/ws',
      providerId: 'lmstudio',
      nCtxDetected: 16384,
      isPeerWorker: true,
      depth: 1,
    });
    expectNoPeerTools(built.baseTools);
    expectNoPeerTools(built.loadout.loadout);
  });

  it('buildSessionLoadout: peer worker AT max depth strips peer_* (leaf)', async () => {
    const built = await buildSessionLoadout(budget16k, {
      workspaceRoot: '/ws',
      providerId: 'lmstudio',
      nCtxDetected: 16384,
      isPeerWorker: true,
      depth: getMaxPeerDepth(),
    });
    expectNoPeerTools(built.baseTools);
    expectNoPeerTools(built.loadout.loadout);
  });

  it('large-tier coordinator build keeps peer_spawn_parallel', async () => {
    const built = await buildSessionLoadout(budget128k, {
      workspaceRoot: '/ws',
      providerId: 'lmstudio',
      nCtxDetected: 128000,
    });
    expect(built.baseTools).toContain('peer_spawn_parallel');
  });
});
