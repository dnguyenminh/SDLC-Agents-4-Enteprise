/**
 * SA4E-89 / SA4E-461 — executeGraphFallback unit tests (mocked GraphService).
 * Split from graph-fallback.test.ts to respect the 200-line file budget (BR-18).
 * Covers: service-unavailable, no-hits, projectId threading (FIX-461-03),
 * direct/neighbor scoring, dedup, error handling. Real-adapter project isolation
 * (TS-6) lives in graph-fallback-scope.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { executeGraphFallback } from '../dispatchers/graph-fallback.js';
import type { GraphNode } from '../../kb-graph/service/constants.js';

describe('executeGraphFallback', () => {
  const mockNodes: GraphNode[] = [
    { id: 'n1', label: 'ProcessClaim', type: 'FUNCTION', tier: 'SHARED', x: 0, y: 0, z: 0, level: 1, clusterId: null },
    { id: 'n2', label: 'ValidateClaim', type: 'FUNCTION', tier: 'SHARED', x: 1, y: 1, z: 1, level: 1, clusterId: null },
  ];

  const mockEdges = [
    { source: 'n1', target: 'n3', weight: 0.8, type: 'CALLS' },
    { source: 'n2', target: 'n4', weight: 0.6, type: 'RELATED_TO' },
  ];

  // SA4E-461 FIX-461-03: neighbours are resolved via getNodesByEntryIds(db, ...)
  // (project-scoped, id-batched) instead of the old global searchNodes scan. The
  // fake db returns the raw graph_nodes rows for neighbours n3/n4.
  const neighborRows = [
    { entry_id: 'n3', label: 'ClaimHandler', type: 'CLASS', tier: 'SHARED', x: 2, y: 2, z: 2, level: 0, cluster_id: null },
    { entry_id: 'n4', label: 'ClaimValidator', type: 'CLASS', tier: 'SHARED', x: 3, y: 3, z: 3, level: 0, cluster_id: null },
  ];
  const fakeDb = { allAsync: vi.fn().mockResolvedValue(neighborRows) } as any;

  beforeEach(() => {
    (globalThis as any).__sqliteGraphService = {
      searchNodes: vi.fn().mockResolvedValue(mockNodes),
      getEdgesForNodeIds: vi.fn().mockResolvedValue(mockEdges),
    };
  });

  afterEach(() => {
    delete (globalThis as any).__sqliteGraphService;
  });

  it('returns empty array when graph service is unavailable', async () => {
    delete (globalThis as any).__sqliteGraphService;
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    expect(results).toEqual([]);
  });

  it('returns empty array when graph search finds no nodes', async () => {
    (globalThis as any).__sqliteGraphService = {
      searchNodes: vi.fn().mockResolvedValue([]),
      getEdgesForNodeIds: vi.fn().mockResolvedValue([]),
    };
    const results = await executeGraphFallback('NonExistentRule', 10, 'projA', fakeDb);
    expect(results).toEqual([]);
  });

  it('threads projectId into the graph search (FIX-461-03)', async () => {
    const svc = (globalThis as any).__sqliteGraphService;
    await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    expect(svc.searchNodes).toHaveBeenCalledWith('ProcessClaim', undefined, undefined, 10, 'projA');
  });

  it('returns direct match results with score 0.5', async () => {
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    const directHits = results.filter(r => r.score === 0.5);
    expect(directHits.length).toBe(2);
    expect(directHits[0].summary).toBe('ProcessClaim');
    expect(directHits[0].source).toBe('graph_fallback');
  });

  it('includes expanded neighbor results with score 0.3', async () => {
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    const neighborHits = results.filter(r => r.score === 0.3);
    expect(neighborHits.length).toBeGreaterThan(0);
  });

  it('deduplicates nodes between direct hits and neighbors', async () => {
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    const ids = results.map(r => r.id);
    const uniqueIds = new Set(ids);
    expect(ids.length).toBe(uniqueIds.size);
  });

  it('gracefully handles graph service errors', async () => {
    (globalThis as any).__sqliteGraphService = {
      searchNodes: vi.fn().mockRejectedValue(new Error('DB connection lost')),
      getEdgesForNodeIds: vi.fn().mockResolvedValue([]),
    };
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    expect(results).toEqual([]);
  });

  it('all results have source: "graph_fallback"', async () => {
    const results = await executeGraphFallback('ProcessClaim', 10, 'projA', fakeDb);
    for (const r of results) {
      expect(r.source).toBe('graph_fallback');
    }
  });
});
