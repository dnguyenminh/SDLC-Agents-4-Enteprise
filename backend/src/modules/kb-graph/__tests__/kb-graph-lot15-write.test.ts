/**
 * SA4E-461 Lot 1.5 (C7 stage 2) — WRITE-path vectors TS-8/TS-9/TS-10.
 *  - TS-8  (FIX-461-04, SEC-461-09): kb_graph_add_node cross-tenant WRITE.
 *  - TS-9  (FIX-461-04 pt 3): entry_id collision oracle neutralized.
 *  - TS-10 (FIX-461-05, SEC-461-10): kb_graph_add_edge endpoint validation.
 * Real SqliteAdapter + real handlers + real GovernedAuditWriter (harness).
 * Vectors per TDD v2.3 §7.7. Split from kb-graph-lot15.test.ts to respect the
 * 200-line gate (Lot 1 BR-18 split precedent).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createLot15Harness, insertNode, type Lot15Harness } from './KBGraphModule.fixtures.js';
import { SCOPE_SECURITY_EVENTS } from '../../../shared/scope-security-codes.js';

describe('Lot 1.5 TS-8/9/10 — kb-graph WRITE family', () => {
  let h: Lot15Harness;

  beforeEach(async () => { h = await createLot15Harness(); });
  afterEach(async () => { await h.adapter.disconnect(); });

  const call = (tool: string, args: Record<string, unknown>) => h.handlers.get(tool)!(args);
  const nodeCount = (projectId: string) =>
    (h.adapter.prepare('SELECT COUNT(*) c FROM graph_nodes WHERE project_id = ?').get(projectId) as any).c;
  const edgeCount = () => (h.adapter.prepare('SELECT COUNT(*) c FROM graph_edges').get() as any).c;

  // ── TS-8: kb_graph_add_node cross-tenant WRITE ─────────────────────────
  // STC: TS-8(a) — caller project_id mismatches trusted stamp => reject.
  it('TS-8a: rejects a cross-tenant project_id on add_node; 0 nodes planted in victim', async () => {
    insertNode(h.adapter, 'b1', 'VictimNode', 'CLASS', 'CODE', 'projB');
    const before = nodeCount('projB');

    const result = await call('kb_graph_add_node', {
      label: 'Planted', entry_id: 'planted-1', project_id: 'projB', __projectId: 'projA',
    });

    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text as string).error.code).toBe('ISOLATION_VIOLATION');
    expect(nodeCount('projB')).toBe(before); // victim project unchanged
    expect(nodeCount('projA')).toBe(0);      // nothing planted anywhere
    // Probing signal logged with the CALLING tool attribution (never the value).
    expect(h.warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'kb_graph_add_node' }),
      SCOPE_SECURITY_EVENTS.GRAPH_SCOPE_MISMATCH,
    );
    const rows = await h.auditRows();
    expect(rows.some(r => r.operation === 'GRAPH_SCOPE_VIOLATION')).toBe(true);
  });

  // STC: TS-8(b) — no project_id arg => node plants ONLY in the trusted project.
  it('TS-8b: plants only in the trusted project when project_id arg absent', async () => {
    const result = await call('kb_graph_add_node', {
      label: 'Mine', entry_id: 'mine-1', __projectId: 'projA',
    });
    expect(result.isError).toBeFalsy();
    const row = h.adapter.prepare("SELECT project_id FROM graph_nodes WHERE entry_id = 'mine-1'").get() as any;
    expect(row.project_id).toBe('projA');
    expect(nodeCount('projB')).toBe(0);
    // Successful mutation => governed GRAPH_WRITE audit row (IC-11 writeInTransaction).
    const rows = await h.auditRows();
    expect(rows.some(r => r.operation === 'GRAPH_WRITE')).toBe(true);
  });

  // STC: TS-8(c) — missing trusted context => fail-closed, no project_id='' planting.
  it('TS-8c: fails closed without trusted context (no empty-project planting)', async () => {
    const result = await call('kb_graph_add_node', { label: 'Orphan', entry_id: 'orphan-1' });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text as string).error.code).toBe('PROJECT_CONTEXT_REQUIRED');
    expect((h.adapter.prepare('SELECT COUNT(*) c FROM graph_nodes').get() as any).c).toBe(0);
    const rows = await h.auditRows();
    expect(rows.some(r => r.operation === 'GRAPH_SCOPE_VIOLATION')).toBe(true);
  });

  // ── TS-9: entry_id collision oracle neutralized ────────────────────────
  // STC: TS-9 — foreign vs own-project collisions are indistinguishable;
  // no victim metadata/project attribution in ANY response.
  it('TS-9: collision refusals carry one generic code — no oracle, no metadata', async () => {
    // Seed victim project B with entry_id X carrying distinctive metadata.
    insertNode(h.adapter, 'X', 'VictimSecretLabel', 'SECRET_TYPE', 'SECRET_TIER', 'projB');

    // (a) attacker A tries X (exists in B) => refuse WITHOUT returning the node.
    const a = await call('kb_graph_add_node', { entry_id: 'X', label: 'Attack', __projectId: 'projA' });
    expect(a.isError).toBe(true);
    const dataA = JSON.parse(a.content[0].text as string);
    expect(dataA.error.code).toBe('ENTRY_ID_CONFLICT');
    const textA = JSON.stringify(a);
    expect(textA).not.toContain('VictimSecretLabel');
    expect(textA).not.toContain('SECRET_TYPE');
    expect(textA).not.toContain('SECRET_TIER');
    expect(textA).not.toContain('projB');

    // (b) unknown Y plants successfully in A — the ONLY difference is
    // conflict-vs-success (accepted residual signal, TDD §5.7.1 pt 3).
    const b = await call('kb_graph_add_node', { entry_id: 'Y', label: 'Fresh', __projectId: 'projA' });
    expect(b.isError).toBeFalsy();

    // (c) re-adding Y (already A's own) => IDENTICAL error object as (a):
    // own-vs-foreign indistinguishable => no existence/attribution oracle.
    const c = await call('kb_graph_add_node', { entry_id: 'Y', label: 'Again', __projectId: 'projA' });
    expect(c.isError).toBe(true);
    expect(JSON.parse(c.content[0].text as string).error).toEqual(dataA.error);
    const rows = await h.auditRows();
    expect(rows.filter(r => r.operation === 'GRAPH_SCOPE_VIOLATION').length).toBe(2); // (a) + (c)
  });

  // ── TS-10: kb_graph_add_edge endpoint validation ───────────────────────
  // STC: TS-10 — cross-project + within-victim fabrication + dangling all
  // refuse with ONE generic code; legitimate path keeps working.
  it('TS-10: endpoints must resolve in the caller project before INSERT', async () => {
    insertNode(h.adapter, 'a1', 'A1', 'CLASS', 'CODE', 'projA');
    insertNode(h.adapter, 'a2', 'A2', 'CLASS', 'CODE', 'projA');
    insertNode(h.adapter, 'b1', 'B1', 'CLASS', 'CODE', 'projB');
    insertNode(h.adapter, 'b2', 'B2', 'CLASS', 'CODE', 'projB');
    const before = edgeCount();

    // (a) cross-project endpoint (a1 in A, b1 in B).
    const a = await call('kb_graph_add_edge', { source: 'a1', target: 'b1', __projectId: 'projA' });
    expect(a.isError).toBe(true);
    const dataA = JSON.parse(a.content[0].text as string);
    expect(dataA.error.code).toBe('ENDPOINT_NOT_FOUND');

    // (b) within-victim fabrication — BOTH endpoints in B must still be blocked.
    const b = await call('kb_graph_add_edge', { source: 'b1', target: 'b2', __projectId: 'projA' });
    expect(JSON.parse(b.content[0].text as string).error).toEqual(dataA.error);

    // (c) dangling endpoint — SAME code+message as foreign (no existence oracle).
    const c = await call('kb_graph_add_edge', { source: 'a1', target: 'no-such-id', __projectId: 'projA' });
    expect(JSON.parse(c.content[0].text as string).error).toEqual(dataA.error);

    // 0 edges inserted by any refused attempt.
    expect(edgeCount()).toBe(before);

    // (d) legitimate path — both endpoints in A keeps working.
    const d = await call('kb_graph_add_edge', { source: 'a1', target: 'a2', __projectId: 'projA' });
    expect(d.isError).toBeFalsy();
    expect(edgeCount()).toBe(before + 1);
    const rows = await h.auditRows();
    expect(rows.some(r => r.operation === 'GRAPH_WRITE')).toBe(true);

    // (e) no trusted context => refuse, 0 edges.
    const e = await call('kb_graph_add_edge', { source: 'a1', target: 'a2' });
    expect(JSON.parse(e.content[0].text as string).error.code).toBe('PROJECT_CONTEXT_REQUIRED');
    expect(edgeCount()).toBe(before + 1);
  });

  // Self-loop (source === target) refuses via the same endpoint path (§5.7.2 pt 2).
  it('TS-10 note: self-loop refuses through the endpoint validation path', async () => {
    insertNode(h.adapter, 'a1', 'A1', 'CLASS', 'CODE', 'projA');
    const result = await call('kb_graph_add_edge', { source: 'a1', target: 'a1', __projectId: 'projA' });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text as string).error.code).toBe('ENDPOINT_NOT_FOUND');
    expect(edgeCount()).toBe(0);
  });
});
