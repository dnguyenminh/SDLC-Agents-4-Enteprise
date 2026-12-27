/**
 * SA4E-461 Wave 2 — GraphLeg unit tests (IC-44/IC-50, AC2.3/AC2.6/AC2.7).
 *
 * Covers: the token-overlap ranking with its deterministic tie-break chain
 * (exact label > shorter label > id asc), the MANDATORY project filter
 * (zero cross-tenant nodes), the non-numeric entry_id exclusion (fusion-key
 * integrity) and the fail-closed refusal. Reuses the Lot 1.5 graph fixtures
 * (GRAPH_SCHEMA + insertNode) — no duplicate helpers.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { GRAPH_SCHEMA, insertNode } from '../../../../../kb-graph/__tests__/KBGraphModule.fixtures.js';
import { rankNodes } from '../../../../../kb-graph/service/graph-ranking.js';
import { GraphLeg, toEntryId } from '../../legs/GraphLeg.js';

const PROA = 'proj-graph-a';
const PROB = 'proj-graph-b';

describe('SA4E-461 UT — GraphLeg (IC-44/IC-50)', () => {
  let db: SqliteAdapter;
  let leg: GraphLeg;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(GRAPH_SCHEMA);
    leg = new GraphLeg(db);
    // Project A — multi-word labels so the token-overlap ranking is visible.
    insertNode(db, '101', 'Work List Actions', 'CLASS', 'SHARED', PROA);
    insertNode(db, '102', 'Work List', 'CLASS', 'SHARED', PROA);
    insertNode(db, '103', 'Work List Helper Extra Long', 'CLASS', 'SHARED', PROA);
    // Project B — a label COLLIDES with A's (cross-tenant probe).
    insertNode(db, '201', 'Work List', 'CLASS', 'SHARED', PROB);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-GL-01: ranks by overlap then the tie-break chain (IC-50)', async () => {
    // Candidates (LIKE '%work list%'): 101, 102, 103 — all overlap 2/2 = 1.0
    // => the tie-break decides: exact label (102) first, then length asc.
    const result = await leg.search('work list', PROA, 10);
    expect(result.leg).toBe('graph');
    expect(result.rankedEntryIds).toEqual([102, 101, 103]);
  });

  it('UT-GL-02: project isolation — zero cross-tenant nodes (AC2.6)', async () => {
    const result = await leg.search('work list', PROA, 50);
    expect(result.rankedEntryIds).not.toContain(201); // B's colliding label
    expect(result.rankedEntryIds.length).toBe(3); // only A's nodes
  });

  it('UT-GL-03: fail-closed — missing projectId refuses', async () => {
    const result = await leg.search('work list', '', 10);
    expect(result.rankedEntryIds).toEqual([]);
  });

  it('UT-GL-04: non-numeric entry_ids cannot map to an entry — excluded', async () => {
    insertNode(db, 'pega:Rule-Obj-Flow:X', 'Some Flow', 'CLASS', 'SHARED', PROA);
    insertNode(db, '104', 'Some Flow Helper', 'CLASS', 'SHARED', PROA);
    const result = await leg.search('some flow', PROA, 10);
    // The numeric node resolves; the pega-shaped id is dropped (fusion key).
    expect(result.rankedEntryIds).toEqual([104]);
  });

  it('UT-GL-05: rankNodes tie-break chain — exact > shorter label > id asc', () => {
    const nodes = [
      { id: '2', label: 'Work List Actions', type: 'T' },
      { id: '1', label: 'work list', type: 'T' },            // exact (case-insens.)
      { id: '3', label: 'Work List Helper Extra', type: 'T' },
    ];
    const ranked = rankNodes('work list', nodes);
    expect(ranked[0].id).toBe('1'); // exact label match wins
    // Remaining two overlap equally => shorter label first (deterministic).
    expect(ranked[1].id).toBe('2');
    expect(ranked[2].id).toBe('3');
  });

  it('UT-GL-06: toEntryId — positive integers only', () => {
    expect(toEntryId('101')).toBe(101);
    expect(toEntryId('pega:X')).toBeNull();
    expect(toEntryId('0')).toBeNull();
    expect(toEntryId('-5')).toBeNull();
    expect(toEntryId('1.5')).toBeNull();
  });
});
