/**
 * GraphService.mergeGraph tests — RETARGETED from the kb_graph_merge TOOL
 * (removed from the tool surface by SA4E-461 FIX-461-07 / Q7 REMOVE, TDD
 * §5.7.4 pt 4: no orphan/failing tests — coverage moves to the service layer
 * because the facade method is intentionally kept for a future RBAC
 * admin-route ticket). Tool-surface removal is asserted in kb-graph-lot15-surface.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import type { GraphService } from '../service/index.js';
import { createGraphModule, insertNode, insertEdge } from './KBGraphModule.fixtures.js';

describe('GraphService.mergeGraph (service layer — tool REMOVED, FIX-461-07)', () => {
  let adapter: SqliteAdapter;
  let svc: GraphService;

  beforeEach(async () => {
    ({ adapter, svc } = await createGraphModule());
  });

  afterEach(async () => adapter.disconnect());

  it('returns empty for no projectIds', async () => {
    const data = await svc.mergeGraph([]);
    expect(data.stats.totalNodes).toBe(0);
    expect(data.stats.projectCount).toBe(0);
  });

  it('merges nodes from multiple projects', async () => {
    insertNode(adapter, 'n1', 'A', 'CLASS', 'CODE', 'proj1');
    insertNode(adapter, 'n2', 'B', 'CLASS', 'CODE', 'proj2');

    const data = await svc.mergeGraph(['proj1', 'proj2']);
    expect(data.stats.totalNodes).toBe(2);
    expect(data.stats.projectCount).toBe(2);
    expect(data.stats.conflicts).toBe(0);
  });

  it('detects label conflicts across projects', async () => {
    insertNode(adapter, 'n1', 'SameLabel', 'CLASS', 'CODE', 'proj1');
    insertNode(adapter, 'n2', 'SameLabel', 'CLASS', 'CODE', 'proj2');

    const data = await svc.mergeGraph(['proj1', 'proj2']);
    expect(data.stats.conflicts).toBeGreaterThanOrEqual(1);
  });

  it('includes edges in merged result', async () => {
    insertNode(adapter, 'n1', 'A', 'CLASS', 'CODE', 'proj1');
    insertNode(adapter, 'n2', 'B', 'CLASS', 'CODE', 'proj1');
    insertEdge(adapter, 'n1', 'n2', 0.5);

    const data = await svc.mergeGraph(['proj1']);
    expect(data.edges).toHaveLength(1);
    expect((data.edges[0] as any).type).toBe('RELATED_TO');
  });
});
