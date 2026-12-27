/**
 * SA4E-462 — loop action seams: rerank by term overlap, filter (remove-only),
 * and the memory action returning only segments not already in the context.
 */
import { describe, it, expect } from 'vitest';
import { buildMemoryFn, filterByTerms, rerankByTerms } from '../GenerationSeams.js';
import { segment } from './gen-fixtures.js';
const scope = { projectId: 'p', userId: 'u' };
describe('GenerationSeams', () => {
  const hit = segment(1, 'cache ttl is configured here');
  const miss = segment(2, 'unrelated text');
  it('rerankByTerms puts the segment with query terms first', async () => {
    const out = await rerankByTerms([miss, hit], 'cache ttl');
    expect(out.map((s) => s.source.entry_id)).toEqual([1, 2]);
  });
  it('filterByTerms drops zero-overlap segments, returns [] when nothing changes', async () => {
    expect((await filterByTerms([hit, miss], 'cache ttl')).map((s) => s.source.entry_id)).toEqual([1]);
    expect(await filterByTerms([hit], 'cache ttl')).toEqual([]);
  });
  it('memoryFn returns only new segments and [] without a retrieval seam', async () => {
    const memoryFn = buildMemoryFn(async () => [hit, miss]);
    const out = await memoryFn('q', undefined, scope, [hit]);
    expect(out.map((s) => s.source.entry_id)).toEqual([2]);
    expect(await buildMemoryFn(null)('q', undefined, scope)).toEqual([]);
  });
});
