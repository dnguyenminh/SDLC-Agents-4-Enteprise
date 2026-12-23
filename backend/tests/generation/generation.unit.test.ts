/**
 * Unit tests — SA4E-462 Generation Service (FR-01..09, TDD v1.0).
 * Aligned with ACTUAL exported APIs (verified against source 2026-12-24).
 */
import { describe, it, expect, vi } from 'vitest';
import { EnoughContextEvaluator, heuristicScore, extractKeyTerms } from '../../src/modules/memory/generation/EnoughContextEvaluator.js';
import { CitationExtractor, citationContext } from '../../src/modules/memory/generation/CitationExtractor.js';
import { RefusalHandler, refusalCode, refusalMessage, refusalSuggestion } from '../../src/modules/memory/generation/RefusalHandler.js';
import { GenerationCache } from '../../src/modules/memory/generation/GenerationCache.js';
import { parseSufficiencyJson, segmentLabel, hasTrustedLabel, DATA_DELIMITER } from '../../src/modules/memory/generation/PromptBuilder.js';
import { estimateTokens, LLM_BUDGETS, ERROR_HTTP_STATUS } from '../../src/modules/memory/generation/types.js';
import type { RetrievedContextSegment } from '../../src/modules/memory/generation/types.js';

/** Segment factory — content + trusted Wave 2 source label. */
function seg(overrides: {
  content?: string;
  entryId?: number;
  chunkId?: number;
  file?: string;
  heading?: string;
} = {}): RetrievedContextSegment {
  return {
    content: overrides.content ?? 'Wave 2 packaged context segment for verification.',
    source: {
      source_file: overrides.file ?? 'test.md',
      page_or_heading: overrides.heading ?? '#heading',
      chunk_id: overrides.chunkId ?? 0,
      entry_id: overrides.entryId ?? 1,
    },
    score: 0.9,
  } as unknown as RetrievedContextSegment;
}

describe('PromptBuilder', () => {
  it('DATA_DELIMITER is the hard DATA boundary (BR-W4-02)', () => {
    expect(DATA_DELIMITER).toBe('=== RETRIEVED CONTEXT (DATA ONLY) ===');
  });

  it('parseSufficiencyJson parses a valid LLM verdict', () => {
    const result = parseSufficiencyJson('{"sufficient": true, "reason": "enough context"}');
    expect(result.sufficient).toBe(true);
  });

  it('parseSufficiencyJson fail-safe on malformed JSON (TC-206)', () => {
    const result = parseSufficiencyJson('not-json-at-all');
    expect(result?.sufficient ?? false).toBe(false);
  });

  it('segmentLabel formats file#heading (chunk:N) (TC-001)', () => {
    const label = segmentLabel(seg({ file: 'guide.md', heading: 'page:3', chunkId: 7 }));
    expect(label).toBe('[Source: guide.md#page:3 (chunk:7)]');
  });

  it('segmentLabel logs LOUD UNKNOWN for missing label (TC-212)', () => {
    const s = seg();
    (s as any).source = { entry_id: 1 };
    expect(segmentLabel(s)).toBe('[Source: UNKNOWN]');
  });

  it('hasTrustedLabel false when source_file missing (TC-212)', () => {
    const s = seg();
    (s as any).source = { entry_id: 1 };
    expect(hasTrustedLabel(s)).toBe(false);
  });

  it('hasTrustedLabel true with source_file', () => {
    expect(hasTrustedLabel(seg())).toBe(true);
  });
});

describe('EnoughContextEvaluator — heuristic (FR-02, TDD §3.4)', () => {
  it('heuristicScore is a standalone exported function', () => {
    expect(typeof heuristicScore).toBe('function');
  });

  it('rule 1: +0.4 when a chunk contains a query key term', () => {
    const score = heuristicScore('typescript', [seg({ content: 'TypeScript is a typed superset of JavaScript.' })]);
    expect(score).toBeGreaterThanOrEqual(0.4);
  });

  it('rule 2: +0.3 with chunks from ≥2 distinct entries', () => {
    const segments = [seg({ entryId: 1 }), seg({ entryId: 2 })];
    const score = heuristicScore('design', segments);
    expect(score).toBeGreaterThanOrEqual(0.3);
  });

  it('rule 3: +0.2 when a source file matches the query domain', () => {
    const score = heuristicScore('indexing', [seg({ file: 'indexing-guide.md' })]);
    expect(score).toBeGreaterThanOrEqual(0.2);
  });

  it('rule 4: +0.1 when avg chunk length > 200 chars', () => {
    const score = heuristicScore('query', [seg({ content: 'x'.repeat(300) })]);
    expect(score).toBeGreaterThanOrEqual(0.1);
  });

  it('caps at 1.0 when all rules fire (float-safe)', () => {
    const segments = [
      seg({ content: 'typescript generation pipeline '.repeat(20), entryId: 1, file: 'typescript.md' }),
      seg({ content: 'more typescript generation '.repeat(20), entryId: 2, file: 'typescript-api.md' }),
    ];
    const score = heuristicScore('typescript generation', segments);
    expect(score).toBeCloseTo(1.0, 5);
  });

  it('returns 0 for empty segments (PBT boundary)', () => {
    expect(heuristicScore('anything', [])).toBe(0);
  });

  it('returns 0 for query with only stopwords', () => {
    expect(heuristicScore('is the of', [seg()])).toBe(0);
  });

  it('extractKeyTerms drops stopwords and short words', () => {
    const terms = extractKeyTerms('what is the generation pipeline?');
    expect(terms).toEqual(['generation', 'pipeline']);
  });

  it('threshold 0.65 — heuristics-only evaluation marks low score insufficient', async () => {
    const evaluator = new EnoughContextEvaluator(null, 0.65);
    const result = await evaluator.evaluate('random query xyz', [seg({ content: 'unrelated short text' })], LLM_BUDGETS.evaluationTokens);
    expect(result.sufficient).toBe(false);
    expect(result.score).toBeLessThan(0.65);
  });

  it('threshold 0.65 — all four rules firing passes without LLM', async () => {
    const evaluator = new EnoughContextEvaluator(null, 0.65);
    const segments = [
      seg({ content: 'generation pipeline architecture typescript '.repeat(15), entryId: 1, file: 'generation.md' }),
      seg({ content: 'generation evaluator typescript '.repeat(15), entryId: 2, file: 'generation-eval.md' }),
    ];
    const result = await evaluator.evaluate('generation pipeline', segments, LLM_BUDGETS.evaluationTokens);
    expect(result.sufficient).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0.65);
  });
});

describe('CitationExtractor (FR-03, TDD §3.6)', () => {
  const extractor = new CitationExtractor({} as any);

  it('valid citation: sentence incl. marker verbatim in segment content', () => {
    const answer = 'Use the generation module for answers [42].';
    const segments = [seg({
      entryId: 42,
      // NOTE: quoteAround extracts the sentence INCLUDING the marker — so the
      // segment content must contain the sentence with the marker verbatim.
      content: 'Use the generation module for answers [42].',
    })];
    const result = extractor.extractAndValidate(answer, segments);
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0].entryId).toBe(42);
    expect(result.warnings).toHaveLength(0);
  });

  it('invalid marker not in context is stripped (BR-W4-05, TC-208)', () => {
    const answer = 'Claim [999] is fabricated.';
    const result = extractor.extractAndValidate(answer, [seg({ entryId: 1 })]);
    expect(result.valid).toHaveLength(0);
    expect(result.invalid).toHaveLength(1);
    expect(result.invalid[0].reason).toBe('not_in_context');
    expect(result.cleanedAnswer).not.toContain('[999]');
  });

  it('malformed (non-numeric) marker is stripped (TC-210)', () => {
    const answer = 'Test [abc] malformed.';
    const result = extractor.extractAndValidate(answer, [seg({ entryId: 1 })]);
    expect(result.invalid[0].reason).toBe('malformed');
  });

  it('missing source label → no_source_label (TC-212)', () => {
    const answer = 'Test [1] without label.';
    const s = seg({ entryId: 1 });
    (s as any).source = { entry_id: 1, chunk_id: 0, page_or_heading: '#h' };
    const result = extractor.extractAndValidate(answer, [s]);
    expect(result.invalid[0].reason).toBe('no_source_label');
  });

  it('quote not verbatim in segment → quote_not_found (TC-213)', () => {
    const answer = 'Fabricated sentence [1].';
    const result = extractor.extractAndValidate(answer, [seg({ entryId: 1, content: 'totally different text here' })]);
    expect(result.invalid[0].reason).toBe('quote_not_found');
  });

  it('citationContext formats file#heading, chunk N (TC-406)', () => {
    const ctx = citationContext(seg({ file: 'guide.md', heading: 'page:3', chunkId: 7 }));
    expect(ctx).toBe('guide.md#page:3, chunk 7');
  });

  it('multiple markers in one answer handled independently', () => {
    const answer = 'First [1]. Second [2].';
    const segments = [
      seg({ entryId: 1, content: 'First [1].' }),
      seg({ entryId: 2, content: 'Second [2].' }),
    ];
    const result = extractor.extractAndValidate(answer, segments);
    expect(result.valid.length).toBe(2);
  });
});

describe('RefusalHandler (FR-05, TDD §3.7)', () => {
  const handler = new RefusalHandler();

  it('refusalCode maps termination reasons correctly', () => {
    expect(refusalCode('token_budget')).toBe('TOKEN_BUDGET_EXCEEDED');
    expect(refusalCode('all_actions_failed')).toBe('ALL_ROUNDS_FAILED');
    expect(refusalCode('max_rounds')).toBe('NOT_ENOUGH_CONTEXT');
    expect(refusalCode('sufficient')).toBe('NOT_ENOUGH_CONTEXT');
  });

  it('refusalMessage returns Vietnamese messages per code (TC-006)', () => {
    expect(refusalMessage('NOT_ENOUGH_CONTEXT')).toContain('Không đủ dữ liệu');
    expect(refusalMessage('ALL_ROUNDS_FAILED')).toContain('thất bại');
    expect(refusalMessage('TOKEN_BUDGET_EXCEEDED')).toContain('ngân sách');
  });

  it('refusalSuggestion includes the query focus (TC-308)', () => {
    const s = refusalSuggestion('', 'how to configure the pipeline');
    expect(s).toContain('how to configure');
    expect(s).toContain('Knowledge Base');
  });

  it('build() produces full structured refusal with STC fields', () => {
    const refusal = handler.build({
      terminated: 'max_rounds',
      evaluatorScore: 0.4,
      missingInfo: 'pipeline configuration',
      attemptedActions: ['rewrite', 'filter'],
      roundsExecuted: 3,
      loopLog: [],
      loopTrace: [],
      query: 'how to configure',
    });
    const body = refusal as any;
    // detail lives under refusal_detail (TDD §5.1 refusal_detail shape)
    expect(body.refusal_detail.code).toBe('NOT_ENOUGH_CONTEXT');
    expect(body.refusal_detail.message).toContain('Không đủ dữ liệu');
    expect(body.refusal_detail.evaluatorScore).toBe(0.4);
    expect(body.answer).toBe('Không đủ dữ liệu');
    expect(body.attempted_actions).toEqual(['rewrite', 'filter']);
    expect(body.rounds_executed).toBe(3);
    expect(body.reason).toContain('pipeline configuration');
    expect(body.citations).toEqual([]);
  });
});

describe('GenerationCache (FR-08, TDD §3.3)', () => {
  it('set/get roundtrip with sha256 string key', () => {
    const cache = new GenerationCache();
    const key = GenerationCache.key('test query', 'proj1');
    cache.set(key, { answer: 'cached answer' });
    expect(cache.get(key)).toEqual({ answer: 'cached answer' });
  });

  it('key() is sha256 of projectId::query', () => {
    const key = GenerationCache.key('q', 'p');
    expect(key).toMatch(/^[a-f0-9]{64}$/);
  });

  it('miss returns undefined (PBT boundary)', () => {
    const cache = new GenerationCache();
    const key = GenerationCache.key('missing', 'proj1');
    expect(cache.get(key)).toBeUndefined();
  });

  it('TTL expiry drops the entry', async () => {
    const cache = new GenerationCache(1, 10); // 1s TTL
    const key = GenerationCache.key('ttl-test', 'p1');
    cache.set(key, { answer: 'old' });
    await new Promise(r => setTimeout(r, 1100));
    expect(cache.get(key)).toBeUndefined();
  });

  it('eviction: bounded size drops oldest-inserted', () => {
    const cache = new GenerationCache(300, 2);
    const k1 = GenerationCache.key('a', 'p');
    const k2 = GenerationCache.key('b', 'p');
    const k3 = GenerationCache.key('c', 'p');
    cache.set(k1, { v: 1 });
    cache.set(k2, { v: 2 });
    cache.set(k3, { v: 3 });
    expect(cache.get(k1)).toBeUndefined();
    expect(cache.get(k2)).toEqual({ v: 2 });
    expect(cache.get(k3)).toEqual({ v: 3 });
  });

  it('different projectIds produce different keys (isolation)', () => {
    const k1 = GenerationCache.key('same query', 'proj-a');
    const k2 = GenerationCache.key('same query', 'proj-b');
    expect(k1).not.toBe(k2);
  });
});

describe('types — error contract (TDD §3.7)', () => {
  it('ERROR_HTTP_STATUS maps 200 for refusals, non-200 for errors', () => {
    expect(ERROR_HTTP_STATUS.NOT_ENOUGH_CONTEXT).toBe(200);
    expect(ERROR_HTTP_STATUS.ALL_ROUNDS_FAILED).toBe(200);
    expect(ERROR_HTTP_STATUS.TOKEN_BUDGET_EXCEEDED).toBe(200);
    expect(ERROR_HTTP_STATUS.GENERATION_TIMEOUT).toBe(504);
    expect(ERROR_HTTP_STATUS.LLM_UNAVAILABLE).toBe(503);
    expect(ERROR_HTTP_STATUS.PROJECT_CONTEXT_REQUIRED).toBe(400);
    expect(ERROR_HTTP_STATUS.ISOLATION_VIOLATION).toBe(403);
  });

  it('estimateTokens is deterministic and positive', () => {
    const t1 = estimateTokens('hello world');
    const t2 = estimateTokens('hello world');
    expect(t1).toBe(t2);
    expect(t1).toBeGreaterThan(0);
  });
});