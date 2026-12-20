/**
 * SA4E-461 Wave 2 — filter-before-paging tests (IC-46/IC-47, AC2.4).
 *
 * Covers: filters apply to the WHOLE candidate set before the page slice
 * (anti-starvation — a rare filter still fills the page from the filtered
 * corpus), INVALID_FILTER refusals and the in-memory filter semantics
 * (tags / module / source_prefix / scope / page+heading chunk metadata).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../core.js';
import {
  HybridFilterPipeline, hasAllTags, hasModuleTag,
} from '../HybridFilterPipeline.js';
import { HybridSearchService } from '../HybridSearchService.js';
import { HybridSearchError, type HybridResult } from '../types.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../vector/provenance.js';
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';
import { makeHybridDb, seedProject, type SeedEntry } from './hybrid-test-fixtures.js';

const PROJECT = 'proj-filter';

/** A HybridResult stub for the pure filter-semantics tests. */
function resultOf(id: number, over: Partial<HybridResult['entry']> = {}): HybridResult {
  return {
    entry: {
      id, content: 'c', summary: `s${id}`, type: 'CONTEXT', tier: 'WORKING', scope: 'PROJECT',
      user_id: null, workspace_id: null, project_id: PROJECT, source: null, source_ref: null,
      tags: '', confidence: 1, access_count: 0, created_at: '', updated_at: '',
      last_accessed_at: null, expires_at: null, pinned: 0, pin_order: 0, structured_map: '',
      quality_score: null, archived: 0, agent_name: null, owner: null, ...over,
    } as HybridResult['entry'],
    score: 1, matchType: 'hybrid-rrf', contributing: [],
  };
}

describe('SA4E-461 UT — HybridFilterPipeline (IC-46/IC-47)', () => {
  let db: SqliteAdapter;
  let pipeline: HybridFilterPipeline;

  beforeEach(async () => {
    db = await makeHybridDb();
    pipeline = new HybridFilterPipeline(db);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-FBP-01: type filter keeps only matching entries (case-insensitive)', async () => {
    const candidates = [resultOf(1, { type: 'DECISION' }), resultOf(2, { type: 'context' })];
    const filtered = await pipeline.apply(candidates, { type: 'CONTEXT' });
    expect(filtered.map((c) => c.entry.id)).toEqual([2]);
  });

  it('UT-FBP-02: scope narrowing — ALL passes, concrete scope filters', async () => {
    const candidates = [resultOf(1, { scope: 'USER' }), resultOf(2, { scope: 'PROJECT' })];
    expect((await pipeline.apply(candidates, { scope: 'all' })).length).toBe(2);
    const scoped = await pipeline.apply(candidates, { scope: 'USER' });
    expect(scoped.map((c) => c.entry.id)).toEqual([1]);
  });

  it('UT-FBP-03: INVALID_FILTER refusals (fail-closed — no partial results)', async () => {
    await expect(pipeline.apply([], { type: '   ' })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(pipeline.apply([], { tier: '' })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(pipeline.apply([], { page: -1 })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(pipeline.apply([], { heading: ' ' })).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(pipeline.apply([], { filters: { sourcePrefix: '' } }))
      .rejects.toMatchObject({ code: 'INVALID_FILTER' });
  });

  it('UT-FBP-04: page/heading filter on the chunk metadata', async () => {
    const seeded = await seedProject(db, PROJECT, [
      { content: 'page one content', summary: 'one' },
      { content: 'page two content', summary: 'two' },
    ]);
    // Fixtures seed page = i + 1 and heading_path = `Heading ${i}`.
    const candidates = seeded.entryIds.map((id) => resultOf(id));
    const pageOne = await pipeline.apply(candidates, { page: 1 });
    expect(pageOne.map((c) => c.entry.id)).toEqual([seeded.entryIds[0]]);
    const heading = await pipeline.apply(candidates, { heading: 'Heading 1' });
    expect(heading.map((c) => c.entry.id)).toEqual([seeded.entryIds[1]]);
  });

  it('UT-FBP-05: anti-starvation — a rare filter still fills the page (service level)', async () => {
    // 10 entries; only 3 match the type filter; limit 2 => the page must be
    // full (filters ran BEFORE the slice over the whole candidate set).
    const entries: SeedEntry[] = Array.from({ length: 10 }, (_, i) => ({
      content: `entry ${i} ${i % 4 === 0 ? 'rare-decision' : 'common'}`,
      summary: `summary ${i}`,
      type: i % 4 === 0 ? 'DECISION' : 'CONTEXT',
    }));
    const seeded = await seedProject(db, PROJECT, entries);
    const service = new HybridSearchService({
      db, engine: new MemoryEngine(db),
      embedder: {
        generateEmbeddingDetailed: async () => ({
          vector: new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1), modelId: DEFAULT_ACTIVE_MODEL,
        }),
      },
    });
    const result = await service.search({
      query: 'entry', scopeCtx: { userId: 'tester', projectId: PROJECT },
      limit: 2, type: 'DECISION',
    });
    expect(result.results.length).toBe(2); // page FULL despite the rare filter
    for (const r of result.results) expect(r.entry.type).toBe('DECISION');
    void seeded;
  });

  it('UT-FBP-05b: source_prefix filter — startsWith semantics', async () => {
    const candidates = [
      resultOf(1, { source: 'worker-findings/abc/x.md' }),
      resultOf(2, { source: 'other/x.md' }),
    ];
    const filtered = await pipeline.apply(candidates, { filters: { sourcePrefix: 'worker-findings/abc/' } });
    expect(filtered.map((c) => c.entry.id)).toEqual([1]);
  });
});

describe('SA4E-461 UT — filter semantics (tags/module/source)', () => {
  it('UT-FBP-06: hasAllTags — exact tag match on comma storage', () => {
    expect(hasAllTags(resultOf(1, { tags: 'alpha,beta' }).entry, ['alpha'])).toBe(true);
    expect(hasAllTags(resultOf(1, { tags: 'alpha,beta' }).entry, ['alpha', 'beta'])).toBe(true);
    expect(hasAllTags(resultOf(1, { tags: 'alpha,beta' }).entry, ['gamma'])).toBe(false);
    // Substring tags must NOT match (exact semantics).
    expect(hasAllTags(resultOf(1, { tags: 'alphabet,sigma' }).entry, ['alpha'])).toBe(false);
  });

  it('UT-FBP-07: hasModuleTag — prefix semantics (exact or deeper path)', () => {
    expect(hasModuleTag(resultOf(1, { tags: 'module:backend/src' }).entry, 'backend')).toBe(true);
    expect(hasModuleTag(resultOf(1, { tags: 'module:backend' }).entry, 'backend')).toBe(true);
    expect(hasModuleTag(resultOf(1, { tags: 'x,module:backend/src,y' }).entry, 'backend')).toBe(true);
    expect(hasModuleTag(resultOf(1, { tags: 'module:backendx' }).entry, 'backend')).toBe(false);
    expect(hasModuleTag(resultOf(1, { tags: '' }).entry, 'backend')).toBe(false);
  });

});
