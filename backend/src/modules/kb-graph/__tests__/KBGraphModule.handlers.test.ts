/**
 * KBGraphModule handler tests (split from KBGraphModule.test.ts — BR-18).
 * SA4E-461 Lot 1.5: every kb-graph tool now requires the trusted `__projectId`
 * stamp (checkGraphScope) — fixtures pass it explicitly (expected regression
 * surface of FIX-461-04/05/06/07, TDD §7.7 — not a defect). The admin family
 * (merge/cross_sync/remove_cross) is REMOVED from the surface (Q7 REMOVE).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import type { KBGraphModule } from '../KBGraphModule.js';
import { createGraphModule, insertNode, insertEdge } from './KBGraphModule.fixtures.js';

describe('KBGraphModule handlers', () => {
  let adapter: SqliteAdapter;
  let module: KBGraphModule;

  beforeEach(async () => {
    ({ adapter, module } = await createGraphModule());
  });

  afterEach(async () => adapter.disconnect());

  it('kb_graph_stats returns zeros on empty scoped graph', async () => {
    const handlers = module.getToolHandlers();
    const handler = handlers.get('kb_graph_stats')!;
    const result = await handler({ __projectId: 'projA' });
    expect(result.isError).toBe(false);
    const data = JSON.parse(result.content[0].text as string);
    expect(data.nodeCount).toBe(0);
    expect(data.edgeCount).toBe(0);
  });

  it('kb_graph_stats returns correct scoped counts', async () => {
    insertNode(adapter, 'n1', 'Node1', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'n2', 'Node2', 'FUNCTION', 'CODE', 'projA');
    insertNode(adapter, 'n3', 'Foreign', 'CLASS', 'CODE', 'projB');
    insertEdge(adapter, 'n1', 'n2', 0.5);

    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_stats')!({ __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.nodeCount).toBe(2);
    expect(data.edgeCount).toBe(1);
    expect(data.typeDistribution).toEqual({ CLASS: 1, FUNCTION: 1 });
  });

  it('kb_graph_stats refuses without trusted context (FIX-461-06)', async () => {
    const result = await module.getToolHandlers().get('kb_graph_stats')!({});
    expect(result.isError).toBe(true);
    const data = JSON.parse(result.content[0].text as string);
    expect(data.error.code).toBe('PROJECT_CONTEXT_REQUIRED');
  });

  it('kb_graph_query finds nodes by query', async () => {
    insertNode(adapter, 'n1', 'HelloWorld', 'FUNCTION', 'CODE', 'projA');
    insertNode(adapter, 'n2', 'Other', 'CLASS', 'CODE', 'projA');

    const handlers = module.getToolHandlers();
    // SA4E-461 FIX-461-01: scope comes from the trusted __projectId stamp.
    const result = await handlers.get('kb_graph_query')!({ query: 'Hello', __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0].id).toBe('n1');
  });

  it('kb_graph_query filters by type', async () => {
    insertNode(adapter, 'n1', 'A', 'FUNCTION', 'CODE', 'projA');
    insertNode(adapter, 'n2', 'B', 'CLASS', 'CODE', 'projA');

    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_query')!({ type: 'CLASS', __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0].id).toBe('n2');
  });

  it('kb_graph_add_node creates a node in the trusted project', async () => {
    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_add_node')!({
      label: 'TestNode', type: 'CLASS', tier: 'CODE', __projectId: 'projA',
    });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.status).toBe('added');
    expect(data.node).toBeDefined();
    expect(data.node.label).toBe('TestNode');

    const row = adapter.prepare('SELECT project_id FROM graph_nodes WHERE entry_id LIKE ?')
      .get('custom-%') as any;
    expect(row.project_id).toBe('projA'); // FIX-461-04: planted in trusted scope only
  });

  it('kb_graph_add_edge creates an edge between in-project endpoints', async () => {
    insertNode(adapter, 'a', 'A', 'TYPE', 'CODE', 'projA');
    insertNode(adapter, 'b', 'B', 'TYPE', 'CODE', 'projA');

    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_add_edge')!({ source: 'a', target: 'b', __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.status).toBe('added');

    const count = adapter.prepare('SELECT COUNT(*) c FROM graph_edges').get() as any;
    expect(count.c).toBe(1);
  });

  it('kb_graph_add_edge requires source and target', async () => {
    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_add_edge')!({ source: 'a', __projectId: 'projA' });
    expect(result.isError).toBe(true);
  });

  it('kb_graph_community detects clusters in the trusted project', async () => {
    insertNode(adapter, 'a', 'A', 'TYPE', 'CODE', 'projA');
    insertNode(adapter, 'b', 'B', 'TYPE', 'CODE', 'projA');
    insertEdge(adapter, 'a', 'b', 1.0);

    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_community')!({ __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.communities.length).toBeGreaterThanOrEqual(1);
  });

  it('kb_graph_pagerank ranks nodes of the trusted project', async () => {
    insertNode(adapter, 'a', 'A', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'b', 'B', 'CLASS', 'CODE', 'projA');
    insertEdge(adapter, 'a', 'b', 1.0);

    const handlers = module.getToolHandlers();
    const result = await handlers.get('kb_graph_pagerank')!({ top_n: 2, __projectId: 'projA' });
    const data = JSON.parse(result.content[0].text as string);
    expect(data.ranked).toHaveLength(2);
  });

  it('tool definitions carry the 6 scoped tools; admin family REMOVED (FIX-461-07)', () => {
    const defs = module.getToolDefinitions();
    const names = defs.map(d => d.name);
    expect(names).toContain('kb_graph_query');
    expect(names).toContain('kb_graph_add_node');
    expect(names).toContain('kb_graph_add_edge');
    expect(names).toContain('kb_graph_community');
    expect(names).toContain('kb_graph_pagerank');
    expect(names).toContain('kb_graph_stats');
    // Q7 REMOVE — admin family no longer on the tool surface (TDD §5.7.4).
    expect(names).not.toContain('kb_graph_merge');
    expect(names).not.toContain('kb_graph_cross_sync');
    expect(names).not.toContain('kb_graph_remove_cross');
    // FIX-461-04 — project_id no longer discoverable on add_node.
    const addNode = defs.find(d => d.name === 'kb_graph_add_node')!;
    expect(Object.keys((addNode.inputSchema as any).properties ?? {})).not.toContain('project_id');
  });
});
