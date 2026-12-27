/**
 * SA4E-469 unit — rerank stage: reorder top-N, degrade paths (model absent / error / timeout / bad scores)
 * keep the RRF order with a warning and lose no candidate (AC-C.5), cache hit by query hash with TTL and
 * logs that never contain query or document text (AC-C.7), NDCG/recall math.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
const logs = vi.hoisted(() => ({ warn: vi.fn(), info: vi.fn() }));
vi.mock('pino', () => {
  const fake: Record<string, unknown> = { ...logs, debug: vi.fn(), error: vi.fn(), trace: vi.fn(), fatal: vi.fn() };
  fake.child = () => fake;
  return { default: () => fake, pino: () => fake };
});
import { rerankCandidates } from '../rerank-stage.js';
import { RerankCache, rerankCacheKey } from '../RerankCache.js';
import { ndcgAtK } from '../eval/ndcg.js';
import { percentile, recallAtK, relativeChange } from '../eval/recall.js';
import type { RerankScorer } from '../models/RerankTypes.js';
const SECRET_QUERY = 'mật khẩu của giám đốc là gì';
const cands = [1, 2, 3, 4].map((id) => ({ id, text: `document number ${id} private text` }));
const settings = { topIn: 3, topOut: 2, timeoutMs: 200, cacheTtlSec: 60 };
const scorer = (scores: number[]): RerankScorer => ({ score: vi.fn(async () => scores) });
beforeEach(() => { logs.warn.mockClear(); logs.info.mockClear(); });
describe('SA4E-469 rerank stage', () => {
  it('reranks the head (topIn) by score, keeps topOut first, tail order unchanged', async () => {
    const out = await rerankCandidates('q', cands, settings, { scorer: scorer([0.1, 0.9, 0.5]), cache: new RerankCache() });
    expect(out.applied).toBe(true);
    expect(out.order).toEqual([2, 3, 1, 4]);
  });
  it.each([
    ['MODEL_ABSENT', null],
    ['SCORER_ERROR', { score: async () => { throw new Error('onnx crash'); } }],
    ['TIMEOUT', { score: () => new Promise<number[]>((r) => setTimeout(() => r([1, 2, 3]), 1000)) }],
    ['BAD_SCORES', { score: async () => [1] }],
  ])('C.5 %s keeps the RRF order + warning, no result lost', async (reason, s) => {
    const out = await rerankCandidates('q', cands, settings, { scorer: s as RerankScorer | null, cache: new RerankCache() });
    expect(out).toMatchObject({ applied: false, reason });
    expect(out.order).toEqual([1, 2, 3, 4]);
    expect(logs.warn).toHaveBeenCalledWith(expect.objectContaining({ reason }), expect.any(String));
  });
  it('C.7 second identical call is a cache hit (scorer called once); expired TTL recomputes', async () => {
    let now = 0;
    const cache = new RerankCache(() => now);
    const s = scorer([0.1, 0.9, 0.5]);
    await rerankCandidates('q', cands, settings, { scorer: s, cache });
    const hit = await rerankCandidates('q', cands, settings, { scorer: s, cache });
    expect(hit.cacheHit).toBe(true);
    expect(s.score).toHaveBeenCalledTimes(1);
    now = 61_000;
    expect((await rerankCandidates('q', cands, settings, { scorer: s, cache })).cacheHit).toBe(false);
  });
  it('C.7 cache key is a hash; logs carry scores/elapsed only, never query or document text', async () => {
    expect(rerankCacheKey(SECRET_QUERY, [1, 2])).toMatch(/^[0-9a-f]{64}$/);
    await rerankCandidates(SECRET_QUERY, cands, settings, { scorer: scorer([1, 2, 3]), cache: new RerankCache() });
    await rerankCandidates(SECRET_QUERY, cands, settings, { scorer: null, cache: new RerankCache() });
    const dump = JSON.stringify([...logs.info.mock.calls, ...logs.warn.mock.calls]);
    expect(dump).toContain('elapsedMs');
    expect(dump).not.toContain(SECRET_QUERY);
    expect(dump).not.toContain('private text');
  });
});
describe('SA4E-469 eval math', () => {
  it('NDCG@10 and recall@10', () => {
    expect(ndcgAtK([1, 2, 3], new Set([1]))).toBe(1);
    expect(ndcgAtK([2, 1], new Set([1]))).toBeCloseTo(1 / Math.log2(3));
    expect(ndcgAtK([2, 3], new Set([1]))).toBe(0);
    expect(recallAtK([5, 6, 1], new Set([1, 9]))).toBe(0.5);
    expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(relativeChange(0.5, 0.55)).toBeCloseTo(0.1);
  });
});
