/**
 * SA4E-461 FIX-461-01 (SEC-461-01 MAJOR) — kb_graph_query project-scope binding.
 *
 * Verifies the trusted stamp `__projectId` is the ONLY scope source:
 *  - TS-1: caller-supplied `project_id` mismatch => ISOLATION_VIOLATION (0 foreign nodes).
 *  - TS-2: missing trusted context => PROJECT_CONTEXT_REQUIRED (fail-closed, no nodes).
 *  - Harmless match (project_id === trusted) => ignored, query succeeds.
 *  - Edge filtering: cross-project edges dropped (graph_edges has no project_id).
 * Tool-surface vectors per TDD v2.2 §7.6. Real SqliteAdapter + real GraphService.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { ToolHandler } from '../../../types/tool.js';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { GraphService } from '../service/index.js';
import { registerQueryHandlers } from '../kb-graph-handlers.js';
import { GRAPH_SCHEMA, insertNode, insertEdge, log } from './KBGraphModule.fixtures.js';
import { SCOPE_SECURITY_EVENTS } from '../../../shared/scope-security-codes.js';

function parse(result: { content: Array<{ text?: string }> }) {
  return JSON.parse(result.content[0].text as string);
}

describe('kb_graph_query project-scope binding (FIX-461-01)', () => {
  let adapter: SqliteAdapter;
  let handlers: Map<string, ToolHandler>;
  let warnSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(GRAPH_SCHEMA);
    const svc = new GraphService(adapter as any, log);
    warnSpy = vi.fn();
    const logger = { warn: warnSpy, error: vi.fn(), info: vi.fn(), debug: vi.fn() } as any;
    handlers = new Map();
    // db (4th arg) = the in-memory fixture adapter used for project-scoped edges.
    registerQueryHandlers(handlers, svc, logger, adapter);
  });

  afterEach(async () => adapter.disconnect());

  const query = (args: Record<string, unknown>) => handlers.get('kb_graph_query')!(args);

  // STC: TS-1 — cross-project project_id arg is rejected (ISOLATION_VIOLATION).
  it('TS-1: rejects a caller project_id that mismatches the trusted stamp', async () => {
    insertNode(adapter, 'a1', 'SharedLabel', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'b1', 'SharedLabel', 'CLASS', 'CODE', 'projB');

    const result = await query({ query: 'SharedLabel', __projectId: 'projA', project_id: 'projB' });

    expect(result.isError).toBe(true);
    const data = parse(result);
    expect(data.error.code).toBe('ISOLATION_VIOLATION');
    expect(data.nodes).toEqual([]);
    expect(data.edges).toEqual([]);
    // Probing signal logged (never the injected value — B-16).
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'kb_graph_query', project_trusted: 'projA' }),
      SCOPE_SECURITY_EVENTS.GRAPH_SCOPE_MISMATCH,
    );
  });

  // Harmless case: project_id equals the trusted stamp => ignored, query succeeds.
  it('ignores a project_id that matches the trusted stamp', async () => {
    insertNode(adapter, 'a1', 'SharedLabel', 'CLASS', 'CODE', 'projA');

    const result = await query({ query: 'SharedLabel', __projectId: 'projA', project_id: 'projA' });

    expect(result.isError).toBeFalsy();
    const data = parse(result);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0].id).toBe('a1');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // STC: TS-2 — missing trusted context refuses (never returns all projects' nodes).
  it('TS-2: refuses with PROJECT_CONTEXT_REQUIRED when no trusted stamp', async () => {
    insertNode(adapter, 'a1', 'SharedLabel', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'b1', 'SharedLabel', 'CLASS', 'CODE', 'projB');

    const result = await query({ query: 'SharedLabel' });

    expect(result.isError).toBe(true);
    const data = parse(result);
    expect(data.error.code).toBe('PROJECT_CONTEXT_REQUIRED');
    expect(data.nodes).toEqual([]);
  });

  // Isolation: only the trusted project's nodes are returned.
  it('returns only the trusted project nodes for a shared label', async () => {
    insertNode(adapter, 'a1', 'SharedLabel', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'b1', 'SharedLabel', 'CLASS', 'CODE', 'projB');

    const result = await query({ query: 'SharedLabel', __projectId: 'projA' });

    const data = parse(result);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0].id).toBe('a1');
  });

  // Edge filtering (TDD §5.6.1 pt 6): graph_edges has no project_id — cross-project
  // edges are dropped post-fetch; only edges with BOTH endpoints in-project survive.
  it('drops edges whose counterpart endpoint belongs to another project', async () => {
    insertNode(adapter, 'a1', 'NodeA', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'x1', 'NodeX', 'CLASS', 'CODE', 'projA');
    insertNode(adapter, 'b1', 'NodeB', 'CLASS', 'CODE', 'projB');
    insertEdge(adapter, 'a1', 'x1', 0.5); // projA <-> projA (keep)
    insertEdge(adapter, 'a1', 'b1', 0.5); // projA <-> projB (drop)

    const result = await query({ query: 'NodeA', __projectId: 'projA' });

    const data = parse(result);
    expect(data.nodes).toHaveLength(1);
    expect(data.edges).toHaveLength(1);
    expect(data.edges[0].target).toBe('x1');
    expect(data.stats.edgeCount).toBe(1);
  });
});
