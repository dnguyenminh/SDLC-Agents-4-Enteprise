/**
 * SA4E-461 Wave 2 — ContextPackager tests (IC-48, AC2.5, BR-W2-07).
 *
 * Covers: 100% of segments carry a complete source label (file +
 * page/heading + chunk id), the budget is respected with progressive
 * disclosure, and EVERY exclusion has a manifest record (missing metadata /
 * budget exhausted) — nothing is silent.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { ContextPackager } from '../ContextPackager.js';
import type { HybridResult } from '../types.js';
import { makeHybridDb, seedProject } from './hybrid-test-fixtures.js';

const PROJECT = 'proj-packager';

describe('SA4E-461 UT — ContextPackager (IC-48/AC2.5)', () => {
  let db: SqliteAdapter;
  let packager: ContextPackager;
  let results: HybridResult[];

  beforeEach(async () => {
    db = await makeHybridDb();
    packager = new ContextPackager(db);
    const seeded = await seedProject(db, PROJECT, [
      { content: 'alpha content block', summary: 'alpha' },
      { content: 'beta content block', summary: 'beta' },
      { content: 'gamma content block', summary: 'gamma' },
    ]);
    const rows = await db.allAsync<HybridResult['entry']>(
      'SELECT * FROM knowledge_entries WHERE project_id = ? ORDER BY id', [PROJECT],
    );
    expect(rows.length).toBe(seeded.entryIds.length);
    results = rows.map((row) => ({
      entry: row, score: 1, matchType: 'hybrid-rrf', contributing: [],
    }));
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-CP-01: 100% of segments carry a complete source label (BR-W2-07)', async () => {
    const packaged = await packager.package(results, 10_000);
    expect(packaged.segments.length).toBe(3);
    for (const segment of packaged.segments) {
      expect(segment.source.source_file).toBeTruthy();
      expect(segment.source.chunk_id).toBeTypeOf('number');
      expect(segment.source.entry_id).toBeTypeOf('number');
      expect(segment.content).toBeTruthy();
      expect(['full', 'signature', 'reference']).toContain(segment.disclosure_level);
    }
  });

  it('UT-CP-02: the budget is respected — over-budget entries get BUDGET_EXHAUSTED', async () => {
    // Budget 110 (BudgetAllocator overhead 100): the top entries fit at
    // full/signature level; the reference-level third does not => it is
    // excluded WITH a manifest record (never silently dropped).
    const packaged = await packager.package(results, 110);
    expect(packaged.segments.length).toBe(2);
    for (const segment of packaged.segments) expect(segment.content.length).toBeGreaterThan(0);
    const excludedIds = packaged.manifest
      .filter((m) => m.reason === 'BUDGET_EXHAUSTED').map((m) => m.entry_id);
    expect(excludedIds.length).toBe(1);
    const packedIds = packaged.segments.map((s) => s.source.entry_id);
    for (const id of excludedIds) expect(packedIds).not.toContain(id);
    // Every ranked result is EITHER packed OR in the manifest — no silence.
    const accounted = new Set([...packedIds, ...excludedIds]);
    for (const r of results) expect(accounted.has(r.entry.id)).toBe(true);
  });

  it('UT-CP-03: missing chunk metadata => MISSING_SOURCE_METADATA exclusion', async () => {
    // Remove the chunk rows of the second entry — its label source is gone.
    const orphanId = results[1].entry.id;
    await db.runAsync('DELETE FROM knowledge_chunk WHERE entry_id = ?', [orphanId]);
    const packaged = await packager.package(results, 10_000);
    const missing = packaged.manifest.find((m) => m.entry_id === orphanId);
    expect(missing?.reason).toBe('MISSING_SOURCE_METADATA');
    expect(packaged.segments.map((s) => s.source.entry_id)).not.toContain(orphanId);
  });

  it('UT-CP-04: progressive disclosure levels are recorded per segment', async () => {
    const packaged = await packager.package(results, 10_000);
    expect(packaged.disclosures.length).toBe(packaged.segments.length);
    // Top results get 'full' (BudgetAllocator high threshold), the rest
    // downgrade — the levels must be a non-empty governed set.
    expect(packaged.disclosures).toContain('full');
  });
});


