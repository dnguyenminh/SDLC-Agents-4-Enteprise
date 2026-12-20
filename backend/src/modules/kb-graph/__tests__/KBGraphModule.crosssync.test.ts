/**
 * GraphService.crossSync / removeCrossEdges tests — RETARGETED from the
 * kb_graph_cross_sync / kb_graph_remove_cross TOOLS (removed from the tool
 * surface by SA4E-461 FIX-461-07 / Q7 REMOVE, TDD §5.7.4 pt 4: no
 * orphan/failing tests — coverage moves to the service layer because the
 * facade methods are intentionally kept for a future RBAC admin-route
 * ticket). The handler-validation case ("requires source and target") died
 * with the tool surface; tool-removal is asserted in kb-graph-lot15-surface.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import type { GraphService } from '../service/index.js';
import { createGraphModule, insertNode, insertEdge } from './KBGraphModule.fixtures.js';

describe('GraphService.crossSync / removeCrossEdges (service layer — tools REMOVED, FIX-461-07)', () => {
  let adapter: SqliteAdapter;
  let svc: GraphService;

  beforeEach(async () => {
    ({ adapter, svc } = await createGraphModule());
  });

  afterEach(async () => adapter.disconnect());

  it('creates cross edges between matching nodes', async () => {
    insertNode(adapter, 's1', 'Common', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 't1', 'Common', 'CLASS', 'CODE', 'projB');

    const data = await svc.crossSync('projA', 'projB');
    expect(data.edgesCreated).toBe(1);
    expect(data.matches).toBe(1);

    const edge = adapter.prepare('SELECT * FROM graph_edges').get() as any;
    expect(edge.rel_type).toBe('CROSS_TENANT');
    expect(edge.weight).toBe(0.8);
  });

  it('handles no matching nodes', async () => {
    insertNode(adapter, 's1', 'Unique', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 't1', 'Different', 'CLASS', 'CODE', 'projB');

    const data = await svc.crossSync('projA', 'projB');
    expect(data.edgesCreated).toBe(0);
    expect(data.matches).toBe(0);
  });

  it('removeCrossEdges removes CROSS_TENANT edges', async () => {
    insertNode(adapter, 's1', 'Common', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 't1', 'Common', 'CLASS', 'CODE', 'projB');
    insertEdge(adapter, 's1', 't1', 0.8, 'CROSS_TENANT');

    const data = await svc.removeCrossEdges('projA', 'projB');
    expect(data.removed).toBe(1);

    const count = adapter.prepare('SELECT COUNT(*) c FROM graph_edges').get() as any;
    expect(count.c).toBe(0);
  });
});
