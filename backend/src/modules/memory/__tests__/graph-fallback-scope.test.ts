/**
 * SA4E-461 FIX-461-03 (SEC-461-03 MINOR) — graph fallback project scoping.
 *
 * STC: TS-6 — a Pega-shaped zero-result query must yield ZERO foreign nodes:
 *  - the direct graph search is threaded with the trusted projectId;
 *  - neighbour expansion is id-batched + project-scoped (no global scan), so a
 *    neighbour that belongs to another project does not resolve => excluded.
 * Uses a REAL SqliteAdapter + REAL GraphService (two seeded projects).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { GraphService } from '../../kb-graph/service/index.js';
import { executeGraphFallback } from '../dispatchers/graph-fallback.js';
import { GRAPH_SCHEMA, insertNode, insertEdge, log } from '../../kb-graph/__tests__/KBGraphModule.fixtures.js';

describe('graph fallback project scoping (FIX-461-03 / TS-6)', () => {
  let adapter: SqliteAdapter;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(GRAPH_SCHEMA);
    const svc = new GraphService(adapter as any, log);
    (globalThis as any).__sqliteGraphService = svc;
    // projA: n1 (direct hit) + n3 (in-project neighbour). projB: n9 (same label,
    // foreign direct) + n8 (foreign neighbour).
    insertNode(adapter, 'n1', 'Work-Claim', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'n3', 'ClaimHandler', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'n9', 'Work-Claim', 'CLASS', 'CODE', 'projB');
    insertNode(adapter, 'n8', 'CrossNeighbor', 'CLASS', 'CODE', 'projB');
    insertEdge(adapter, 'n1', 'n3', 0.8); // projA <-> projA (resolves)
    insertEdge(adapter, 'n1', 'n8', 0.6); // projA <-> projB (must NOT resolve)
  });

  afterEach(async () => {
    delete (globalThis as any).__sqliteGraphService;
    await adapter.disconnect();
  });

  it('returns only project-A nodes for a Pega-shaped query (0 foreign)', async () => {
    const results = await executeGraphFallback('Work-Claim', 10, 'projA', adapter);
    const ids = results.map(r => r.id);
    expect(ids).toContain('n1');           // direct hit in projA
    expect(ids).not.toContain('n9');       // same label in projB — excluded
    expect(ids).not.toContain('n8');       // foreign neighbour — excluded
  });

  it('expands only in-project neighbours (id-batched, project-scoped)', async () => {
    const results = await executeGraphFallback('Work-Claim', 10, 'projA', adapter);
    const direct = results.filter(r => r.score === 0.5).map(r => r.id);
    const neighbors = results.filter(r => r.score === 0.3).map(r => r.id);
    expect(direct).toEqual(['n1']);
    expect(neighbors).toEqual(['n3']);     // n8 (projB) does not resolve
  });

  it('returns nothing when projectId is empty (fail-closed guard)', async () => {
    const results = await executeGraphFallback('Work-Claim', 10, '', adapter);
    expect(results).toEqual([]);
  });

  it('scopes a project with no matching nodes to an empty result', async () => {
    // projC has no Work-Claim node => direct search empty => fallback empty.
    const results = await executeGraphFallback('Work-Claim', 10, 'projC', adapter);
    expect(results).toEqual([]);
  });
});
