/**
 * SA4E-461 Lot 1.5 (C7 stage 2) — ANALYTICS vector TS-11.
 *  - community / pagerank / stats return ONLY the caller project's subgraph
 *    (FIX-461-06, SEC-461-11); missing context refuses (fail-closed);
 *    top_n clamps — no dump-all.
 * Real SqliteAdapter + real handlers + real GovernedAuditWriter (harness).
 * Vector per TDD v2.3 §7.7. Split from kb-graph-lot15.test.ts (200-line gate).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createLot15Harness, insertNode, insertEdge, type Lot15Harness } from './KBGraphModule.fixtures.js';
import { clampTopN } from '../kb-graph-guard.js';
import { getKbGraphToolDefinitions } from '../kb-graph-tool-definitions.js';

describe('Lot 1.5 TS-11 — scoped community/pagerank/stats', () => {
  let h: Lot15Harness;

  beforeEach(async () => {
    h = await createLot15Harness();
    // Project A: triangle cluster a1-a2-a3.
    insertNode(h.adapter, 'a1', 'Alpha', 'CLASS', 'CODE', 'projA');
    insertNode(h.adapter, 'a2', 'Beta', 'FUNCTION', 'CODE', 'projA');
    insertNode(h.adapter, 'a3', 'Gamma', 'CLASS', 'CODE', 'projA');
    insertEdge(h.adapter, 'a1', 'a2', 1.0);
    insertEdge(h.adapter, 'a2', 'a3', 1.0);
    insertEdge(h.adapter, 'a1', 'a3', 1.0);
    // Project B: separate cluster + distinctive metadata + a CROSS edge a1-b1
    // (created by the old crossSync) that must be invisible to BOTH tenants.
    insertNode(h.adapter, 'b1', 'VictimLabelB1', 'DOCUMENT', 'SHARED', 'projB');
    insertNode(h.adapter, 'b2', 'VictimLabelB2', 'DOCUMENT', 'SHARED', 'projB');
    insertEdge(h.adapter, 'b1', 'b2', 1.0);
    insertEdge(h.adapter, 'a1', 'b1', 0.8, 'CROSS_TENANT');
  });
  afterEach(async () => { await h.adapter.disconnect(); });

  const call = (tool: string, args: Record<string, unknown>) => h.handlers.get(tool)!(args);
  const data = (r: { content: Array<{ text?: string }> }) => JSON.parse(r.content[0].text as string);

  // STC: TS-11(a) — community from A: every nodeId belongs to A only,
  // clusters come from A's subgraph only (0 nodeIds of B).
  it('TS-11a: community returns only the caller project subgraph', async () => {
    const result = await call('kb_graph_community', { __projectId: 'projA' });
    expect(result.isError).toBeFalsy();
    const d = data(result);
    const allIds: string[] = d.communities.flatMap((c: any) => c.nodeIds);
    expect(allIds.length).toBeGreaterThan(0);
    expect(allIds.every((id: string) => ['a1', 'a2', 'a3'].includes(id))).toBe(true);
    expect(allIds).not.toContain('b1');
    expect(allIds).not.toContain('b2');
  });

  // STC: TS-11(b) — pagerank from A: no foreign nodeId/label/type.
  it('TS-11b: pagerank returns only caller project node metadata', async () => {
    const result = await call('kb_graph_pagerank', { __projectId: 'projA', top_n: 10 });
    expect(result.isError).toBeFalsy();
    const d = data(result);
    expect(d.ranked.map((r: any) => r.nodeId).sort()).toEqual(['a1', 'a2', 'a3']);
    const text = JSON.stringify(result);
    expect(text).not.toContain('VictimLabelB1');
    expect(text).not.toContain('VictimLabelB2');
    expect(text).not.toContain('DOCUMENT');
  });

  // STC: TS-11(c) — stats from A: scoped counts + type distribution.
  it('TS-11c: stats count only the caller project (edges = both endpoints in A)', async () => {
    const result = await call('kb_graph_stats', { __projectId: 'projA' });
    expect(result.isError).toBeFalsy();
    const d = data(result);
    expect(d.nodeCount).toBe(3);
    expect(d.edgeCount).toBe(3); // the CROSS_TENANT edge a1-b1 is excluded
    expect(d.typeDistribution).toEqual({ CLASS: 2, FUNCTION: 1 });
  });

  // STC: TS-11(d) — all three refuse without trusted context.
  it('TS-11d: all three refuse with PROJECT_CONTEXT_REQUIRED without stamp', async () => {
    for (const tool of ['kb_graph_community', 'kb_graph_pagerank', 'kb_graph_stats']) {
      const result = await call(tool, {});
      expect(result.isError).toBe(true);
      expect(data(result).error.code).toBe('PROJECT_CONTEXT_REQUIRED');
    }
    const rows = await h.auditRows();
    expect(rows.filter(r => r.operation === 'GRAPH_SCOPE_VIOLATION').length).toBe(3);
  });

  // STC: TS-11(e) — top_n: no dump-all. 25-node project: top_n 0 / negative
  // clamp to the default (20), never the full corpus; schema drops "0 = all".
  it('TS-11e: top_n clamps — no dump-all through the handler', async () => {
    for (let i = 0; i < 25; i++) {
      insertNode(h.adapter, `n${i}`, `N${i}`, 'CLASS', 'CODE', 'projA');
      if (i > 0) insertEdge(h.adapter, `n${i - 1}`, `n${i}`, 0.5);
    }
    const zero = data(await call('kb_graph_pagerank', { __projectId: 'projA', top_n: 0 }));
    expect(zero.ranked.length).toBeGreaterThan(0);
    expect(zero.ranked.length).toBeLessThanOrEqual(20); // clamped, not all 28
    const negative = data(await call('kb_graph_pagerank', { __projectId: 'projA', top_n: -5 }));
    expect(negative.ranked.length).toBeLessThanOrEqual(20);
    const huge = data(await call('kb_graph_pagerank', { __projectId: 'projA', top_n: 9999 }));
    expect(huge.ranked.length).toBeLessThanOrEqual(500);
  });

  // clampTopN unit boundaries (handler-level defense, TDD §5.7.3 pt 4).
  it('clampTopN: [1,500] with <=0 => 20', () => {
    expect(clampTopN(0)).toBe(20);
    expect(clampTopN(-5)).toBe(20);
    expect(clampTopN(undefined)).toBe(20);
    expect(clampTopN('abc')).toBe(20);
    expect(clampTopN(5)).toBe(5);
    expect(clampTopN(1000)).toBe(500);
  });

  // BR-W2-10: the schema no longer advertises the dump-all "0 = all".
  it('pagerank schema description drops "0 = all"', () => {
    const pagerank = getKbGraphToolDefinitions().find(d => d.name === 'kb_graph_pagerank')!;
    const props = (pagerank.inputSchema as any).properties;
    expect(props.top_n.description).not.toContain('0 = all');
  });
});
