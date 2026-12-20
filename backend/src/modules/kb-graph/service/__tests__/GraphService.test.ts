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

describe('GraphService', () => {
  let adapter: SqliteAdapter;
  let svc: GraphService;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(GRAPH_SCHEMA);
    svc = new GraphService(adapter as any, log);
  });

  afterEach(async () => adapter.disconnect());

  describe('searchNodes', () => {
    beforeEach(() => {
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('n1', 'Alpha', 'FUNCTION', 'CODE', 'p1', 0, 0, 0, 0)`).run();
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('n2', 'Beta', 'CLASS', 'CODE', 'p1', 0, 0, 0, 0)`).run();
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('n3', 'Gamma', 'DOCUMENT', 'SHARED', 'p2', 0, 0, 0, 0)`).run();
    });

    // SA4E-461 FIX-461-01: searchNodes is project-scoped (fail-closed guard when
    // projectId is absent). Tests pass an explicit projectId as the 5th arg.
    it('returns only nodes of the given project', async () => {
      const nodes = await svc.searchNodes(undefined, undefined, undefined, 20, 'p1');
      expect(nodes).toHaveLength(2);
      expect(nodes.map(n => n.id).sort()).toEqual(['n1', 'n2']);
    });

    it('filters by query (label LIKE) within project', async () => {
      const nodes = await svc.searchNodes('Alpha', undefined, undefined, 20, 'p1');
      expect(nodes).toHaveLength(1);
      expect(nodes[0].id).toBe('n1');
    });

    it('filters by type within project', async () => {
      const nodes = await svc.searchNodes(undefined, 'CLASS', undefined, 20, 'p1');
      expect(nodes).toHaveLength(1);
      expect(nodes[0].id).toBe('n2');
    });

    it('filters by tier within project', async () => {
      const nodes = await svc.searchNodes(undefined, undefined, 'SHARED', 20, 'p2');
      expect(nodes).toHaveLength(1);
      expect(nodes[0].id).toBe('n3');
    });

    it('respects limit', async () => {
      const nodes = await svc.searchNodes(undefined, undefined, undefined, 1, 'p1');
      expect(nodes).toHaveLength(1);
    });

    it('does NOT return another project node for a matching label (tenant isolation)', async () => {
      const nodes = await svc.searchNodes('Alpha', undefined, undefined, 20, 'p2');
      expect(nodes).toEqual([]);
    });

    it('returns empty when projectId is missing (fail-closed guard)', async () => {
      const nodes = await svc.searchNodes('Alpha');
      expect(nodes).toEqual([]);
    });
  });

  describe('getEdgesForNodeIds', () => {
    beforeEach(() => {
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('a', 'A', 'TYPE', 'CODE', '', 0, 0, 0, 0)`).run();
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('b', 'B', 'TYPE', 'CODE', '', 0, 0, 0, 0)`).run();
      adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
        VALUES ('c', 'C', 'TYPE', 'CODE', '', 0, 0, 0, 0)`).run();
      adapter.prepare(`INSERT INTO graph_edges (source, target, weight, rel_type) VALUES ('a', 'b', 0.8, 'RELATED_TO')`).run();
      adapter.prepare(`INSERT INTO graph_edges (source, target, weight, rel_type) VALUES ('b', 'c', 0.5, 'RELATED_TO')`).run();
    });

    it('returns edges where either endpoint matches', async () => {
      const edges = await svc.getEdgesForNodeIds(['a', 'b']);
      expect(edges).toHaveLength(2);
    });

    it('returns empty for unknown ids', async () => {
      const edges = await svc.getEdgesForNodeIds(['x']);
      expect(edges).toEqual([]);
    });
  });
});
