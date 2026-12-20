/**
 * SA4E-461 FIX-461-06 (SEC-461-11) — project-scoped analytics + stats service
 * tests. Split from GraphService.test.ts (200-line gate; BR-18 split precedent).
 * projectId is a REQUIRED first arg — fail-closed guard when absent.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { GraphService } from '../index.js';
import pino from 'pino';

const GRAPH_SCHEMA = `
CREATE TABLE IF NOT EXISTS graph_nodes (
  entry_id TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'DOCUMENT', tier TEXT NOT NULL DEFAULT 'SHARED',
  project_id TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0, z REAL NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 2, cluster_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS graph_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL, target TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 0.5, rel_type TEXT NOT NULL DEFAULT 'RELATED_TO',
  UNIQUE(source, target)
);
`;

const log = pino({ level: 'silent' });

describe('GraphService — scoped analytics + stats (FIX-461-06)', () => {
  let adapter: SqliteAdapter;
  let svc: GraphService;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(GRAPH_SCHEMA);
    svc = new GraphService(adapter as any, log);
  });

  afterEach(async () => adapter.disconnect());

  const node = (id: string, label: string, type: string, projectId: string) =>
    adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
      VALUES (?, ?, ?, 'CODE', ?, 0, 0, 0, 0)`).run(id, label, type, projectId);
  const edge = (source: string, target: string, weight = 1.0) =>
    adapter.prepare('INSERT INTO graph_edges (source, target, weight) VALUES (?, ?, ?)').run(source, target, weight);

  describe('detectCommunities', () => {
    it('returns empty when no edges', async () => {
      expect(await svc.detectCommunities('p1')).toEqual([]);
    });

    it('returns empty when projectId is missing (fail-closed guard)', async () => {
      expect(await svc.detectCommunities('')).toEqual([]);
    });

    it('detects a single community from connected nodes', async () => {
      node('a', 'A', 'TYPE', 'p1');
      node('b', 'B', 'TYPE', 'p1');
      edge('a', 'b');
      const communities = await svc.detectCommunities('p1', 10, 2);
      expect(communities).toHaveLength(1);
      expect(communities[0].nodeCount).toBe(2);
    });

    it('ignores another project subgraph (tenant isolation)', async () => {
      node('a', 'A', 'TYPE', 'p1');
      node('b', 'B', 'TYPE', 'p1');
      node('x', 'X', 'TYPE', 'p2');
      edge('a', 'b');
      edge('x', 'x');
      const communities = await svc.detectCommunities('p1', 10, 2);
      // 'x' (p2) must never appear in p1's communities.
      expect(communities.flatMap(c => c.nodeIds)).not.toContain('x');
    });
  });

  describe('computePageRank', () => {
    it('returns empty when no edges', async () => {
      expect(await svc.computePageRank('p1')).toEqual([]);
    });

    it('returns empty when projectId is missing (fail-closed guard)', async () => {
      expect(await svc.computePageRank('')).toEqual([]);
    });

    it('ranks nodes by connectivity', async () => {
      node('hub', 'Hub', 'CLASS', 'p1');
      node('a', 'A', 'CLASS', 'p1');
      node('b', 'B', 'CLASS', 'p1');
      edge('hub', 'a');
      edge('hub', 'b');
      edge('a', 'b', 0.5);

      const ranked = await svc.computePageRank('p1', 0.85, 20, 0.001, 3);
      expect(ranked).toHaveLength(3);
      // 'b' has 2 incoming edges (hub→b, a→b) vs hub has 0, so 'b' ranks highest
      expect(ranked[0].nodeId).toBe('b');
    });

    it('never returns another project node metadata (tenant isolation)', async () => {
      node('hub', 'Hub', 'CLASS', 'p1');
      node('a', 'A', 'CLASS', 'p1');
      node('secret', 'SecretLabel', 'CLASS', 'p2');
      edge('hub', 'a');
      edge('secret', 'hub');

      const ranked = await svc.computePageRank('p1', 0.85, 20, 0.001, 10);
      expect(ranked.map(r => r.nodeId)).not.toContain('secret');
      expect(ranked.map(r => r.label)).not.toContain('SecretLabel');
    });
  });

  describe('getGraphStats', () => {
    it('returns zero counts on empty scoped graph', async () => {
      const stats = await svc.getGraphStats('p1');
      expect(stats.nodeCount).toBe(0);
      expect(stats.edgeCount).toBe(0);
      expect(stats.density).toBe(0);
      expect(stats.typeDistribution).toEqual({});
    });

    it('returns correct scoped counts and density', async () => {
      node('a', 'A', 'FUNCTION', 'p1');
      node('b', 'B', 'CLASS', 'p1');
      // Foreign project — must NOT inflate p1's stats.
      node('f1', 'F', 'DOCUMENT', 'p2');
      edge('a', 'b');
      edge('f1', 'a');

      const stats = await svc.getGraphStats('p1');
      expect(stats.nodeCount).toBe(2);
      expect(stats.edgeCount).toBe(1); // only both-endpoints-in-p1 edge counts
      expect(stats.density).toBeGreaterThan(0);
      expect(stats.typeDistribution.FUNCTION).toBe(1);
      expect(stats.typeDistribution.CLASS).toBe(1);
      expect(stats.typeDistribution.DOCUMENT).toBeUndefined();
    });
  });
});
