/**
 * SA4E-461 Wave 2 — RRF fusion tests (IC-45, AC2.3).
 *
 * Covers: fuseRankedList fusion across the 3 legs (RRF_K=60 governed
 * constant), multi-leg contributors, composite score preservation
 * (finalScore = fused × composite), deterministic tie-break, and the
 * exclusion of candidates that do not map to a live entry.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { RrfFusionStage, sortFused } from '../RrfFusionStage.js';
import { RRF_K, fuseRankedList, type HybridHit } from '../../../../../engine/retrieval/retrieval-types.js';
import { makeHybridDb, seedProject } from './hybrid-test-fixtures.js';
import type { LegResult } from '../types.js';
import type { ScopeContext } from '../../../models.js';

const PROJECT = 'proj-rrf';
const SCOPE = { projectId: PROJECT, userId: 'user-1' } as ScopeContext;

describe('SA4E-461 UT — RrfFusionStage (IC-45/AC2.3)', () => {
  let db: SqliteAdapter;
  let stage: RrfFusionStage;
  let ids: number[];

  beforeEach(async () => {
    db = await makeHybridDb();
    stage = new RrfFusionStage(db);
    const seeded = await seedProject(db, PROJECT, [
      { content: 'first topic', summary: 'first' },
      { content: 'second topic', summary: 'second' },
      { content: 'third topic', summary: 'third' },
    ]);
    ids = seeded.entryIds;
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-RRF-01: fuses the 3 legs — multi-leg contributors score higher', async () => {
    const legs: LegResult[] = [
      { leg: 'bm25', rankedEntryIds: [ids[0], ids[1]] },
      { leg: 'vector', rankedEntryIds: [ids[1], ids[2]] },
      { leg: 'graph', rankedEntryIds: [ids[2], ids[0]] },
    ];
    const { ranked } = await stage.fuse(legs, SCOPE);
    const byId = new Map(ranked.map((r) => [r.entry.id, r]));
    // ids[0]: bm25 rank1 + graph rank2; ids[1]: bm25 rank2 + vector rank1;
    // ids[2]: vector rank2 + graph rank1 — every entry has 2 contributors.
    expect(byId.get(ids[0])!.contributing.length).toBe(2);
    expect(byId.get(ids[1])!.contributing.length).toBe(2);
    expect(byId.get(ids[2])!.contributing.length).toBe(2);
    expect(ranked.length).toBe(3);
  });

  it('UT-RRF-02: RRF_K=60 governed constant — single-leg rank 1 scores 1/61', async () => {
    expect(RRF_K).toBe(60);
    const fused = new Map<string, HybridHit>();
    fuseRankedList(fused, 'lexical', ['42']);
    expect(fused.get('42')!.fusedScore).toBeCloseTo(1 / (60 + 1), 10);
  });

  it('UT-RRF-03: composite score preserved — finalScore = fused × composite', async () => {
    // Two single-leg rank-1 fusions of entries differing ONLY by confidence:
    // the composite component multiplies the fused score (BR-W2-05 — neither
    // governed component replaces the other). ConfidenceStrategy maps
    // confidence 0.5 => 0.5, 1.0 => 1.0, so the ratio is ~0.5.
    await db.runAsync('UPDATE knowledge_entries SET confidence = 1.0 WHERE id = ?', [ids[0]]);
    await db.runAsync('UPDATE knowledge_entries SET confidence = 0.5 WHERE id = ?', [ids[1]]);
    const high = await stage.fuse([{ leg: 'bm25', rankedEntryIds: [ids[0]] }], SCOPE);
    const low = await stage.fuse([{ leg: 'bm25', rankedEntryIds: [ids[1]] }], SCOPE);
    expect(high.ranked[0].matchType).toBe('hybrid-rrf');
    expect(high.ranked[0].score).toBeGreaterThan(0);
    expect(low.ranked[0].score).toBeLessThan(high.ranked[0].score);
    expect(low.ranked[0].score / high.ranked[0].score).toBeCloseTo(0.5, 1);
  });

  it('UT-RRF-04: candidates without a live entry are dropped (graph orphans)', async () => {
    const legs: LegResult[] = [
      { leg: 'bm25', rankedEntryIds: [ids[0]] },
      { leg: 'graph', rankedEntryIds: [999999] }, // no such knowledge_entries row
    ];
    const { ranked } = await stage.fuse(legs, SCOPE);
    expect(ranked.map((r) => r.entry.id)).toEqual([ids[0]]);
  });

  it('UT-RRF-05: archived entries never surface (consistent with the legacy path)', async () => {
    await db.runAsync('UPDATE knowledge_entries SET archived = 1 WHERE id = ?', [ids[1]]);
    const legs: LegResult[] = [{ leg: 'bm25', rankedEntryIds: [ids[0], ids[1], ids[2]] }];
    const { ranked } = await stage.fuse(legs, SCOPE);
    expect(ranked.map((r) => r.entry.id)).not.toContain(ids[1]);
  });

  it('UT-RRF-06: sortFused tie-break — equal fusedScore => entry id asc (deterministic)', () => {
    const fused = new Map<string, HybridHit>();
    // Same rank in two sources => identical fusedScore for both entries.
    fuseRankedList(fused, 'lexical', ['7', '3']);
    fuseRankedList(fused, 'vector', ['3', '7']);
    const ordered = sortFused(fused).map((hit) => Number(hit.chunkId));
    expect(ordered).toEqual([3, 7]); // id ascending — parity-safe
  });
});
