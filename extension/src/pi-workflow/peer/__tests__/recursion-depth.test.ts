/**
 * SA4E-445 — recursive delegation depth.
 *
 * parent↔subagent is a bounded tree: a worker (depth 1) can spawn its own
 * sub-workers (depth 2), but a worker AT MAX_PEER_DEPTH is a leaf and cannot
 * spawn further (prevents infinite fan-out).
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool } from '../tab-tools.js';
import { getMaxPeerDepth } from '../constants.js';

describe('SA4E-445 recursion depth', () => {
  it('spawns a worker at depth 1 from the user tab (depth 0)', async () => {
    const h = makeHarness({ promptTurn: vi.fn(async () => ({ text: 'ok', toolCalls: [{ name: 'ls' }] })) });
    h.registry.register(TAB_A, metaFor(TAB_A)); // depth 0 (user tab)

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c1', { role: 'dev-agent', task: 'review', headless: true })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.status).toBe('spawned');
    expect(h.registry.getEntry(body.tabId)?.depth).toBe(1);
  });

  it('a worker below max depth CAN spawn a sub-worker (recursive team)', async () => {
    const h = makeHarness({ promptTurn: vi.fn(async () => ({ text: 'ok', toolCalls: [{ name: 'ls' }] })) });
    // a worker already at depth 1
    h.registry.register(TAB_A, { ...metaFor(TAB_A), depth: 1 });

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c2', { role: 'qa-agent', task: 'sub-review', headless: true })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.status).toBe('spawned');
    expect(h.registry.getEntry(body.tabId)?.depth).toBe(2);
  });

  it('a worker AT max depth is a LEAF — cannot spawn (PEER_003)', async () => {
    const h = makeHarness({ promptTurn: vi.fn(async () => ({ text: 'ok', toolCalls: [] })) });
    h.registry.register(TAB_A, { ...metaFor(TAB_A), depth: getMaxPeerDepth() });

    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);
    const res = (await tool.execute('c3', { role: 'dev-agent', task: 'review' })) as any;
    const body = JSON.parse(res.content[0].text);

    expect(body.error.code).toBe('PEER_003');
    expect(body.error.message).toContain('Max delegation depth');
  });
});