/**
 * PBT tests — SA4E-462 (PBT-1..6 per STC; fast-check v4 core API).
 * Invariants: heuristic score bounds, cache key determinism, refusal contract.
 */
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { EnoughContextEvaluator, heuristicScore } from '../../src/modules/memory/generation/EnoughContextEvaluator.js';
import { CitationExtractor } from '../../src/modules/memory/generation/CitationExtractor.js';
import { RefusalHandler, refusalCode, refusalMessage } from '../../src/modules/memory/generation/RefusalHandler.js';
import { GenerationCache } from '../../src/modules/memory/generation/GenerationCache.js';
import type { RetrievedContextSegment } from '../../src/modules/memory/generation/types.js';

/** Arbitrary segment: flat record (no nested fc.option — v4 compat). */
const arbSegment = fc.record({
  content: fc.string({ maxLength: 400 }),
  source: fc.record({
    source_file: fc.string({ minLength: 1, maxLength: 40 }),
    page_or_heading: fc.string({ maxLength: 30 }),
    chunk_id: fc.integer({ min: 0, max: 9999 }),
    entry_id: fc.integer({ min: 1, max: 9999 }),
  }),
  score: fc.float({ min: 0, max: 1, noNaN: true }),
});

const makeSegment = (overrides: Partial<RetrievedContextSegment> = {}): RetrievedContextSegment => ({
  content: overrides.content ?? 'Wave 2 packaged context segment for verification.',
  source: overrides.source ?? { source_file: 'test.md', page_or_heading: '#h', chunk_id: 0, entry_id: 1 },
  score: 0.9,
} as unknown as RetrievedContextSegment);

describe('PBT-1 — heuristicScore bounded [0,1] for arbitrary inputs', () => {
  it('score ∈ [0,1] for any query × any segment set (standalone fn)', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 200 }),
        fc.array(arbSegment, { maxLength: 8 }),
        (query, segments) => {
          const score = heuristicScore(query, segments as unknown as RetrievedContextSegment[]);
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(1);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('PBT-2 — heuristicScore zero on degenerate inputs', () => {
  it('empty segments → 0 for any query', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 100 }), (query) => {
        expect(heuristicScore(query, [])).toBe(0);
      }),
      { numRuns: 50 },
    );
  });

  it('stopword-only query → 0 for any segments', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 50 }), { maxLength: 4 }), (extras) => {
        const segments = extras.map((c, i) => makeSegment({ content: c, entryId: i + 1 }));
        expect(heuristicScore('is the of', segments)).toBe(0);
      }),
      { numRuns: 50 },
    );
  });
});

describe('PBT-3 — CitationExtractor strips fabricated markers (BR-W4-05, M2=0)', () => {
  // MARKER_RE = /\[([^\][\s]{1,64})\]/g — non-numeric, NON-WHITESPACE markers only.
  const arbMarker = fc
    .string({ minLength: 1, maxLength: 40 })
    .filter(s => !/^\d+$/.test(s) && !/[\s\[\]]/.test(s));

  it('non-numeric marker always stripped with reason=malformed', () => {
    fc.assert(
      fc.property(
        arbMarker,
        fc.string({ minLength: 10, maxLength: 200 }),
        (marker, answer) => {
          const extractor = new CitationExtractor({} as any);
          const withMarker = answer + ` [${marker}]`;
          const result = extractor.extractAndValidate(withMarker, [makeSegment()]);
          const invalid = result.invalid.find(i => i.marker === marker);
          expect(invalid).toBeDefined();
          expect(invalid?.reason).toBe('malformed');
          // fabricated marker NEVER survives (0 fabricated citations)
          expect(result.cleanedAnswer).not.toContain(`[${marker}]`);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('PBT-4 — RefusalHandler contract stable across inputs', () => {
  const handler = new RefusalHandler();

  it('all terminations → valid code, Vietnamese message', () => {
    fc.assert(
      fc.property(
        fc.float({ min: 0, max: 1, noNaN: true }),
        fc.string({ minLength: 1, maxLength: 80 }),
        (score, query) => {
          for (const terminated of ['token_budget', 'all_actions_failed', 'max_rounds'] as const) {
            const code = refusalCode(terminated);
            const msg = refusalMessage(code);
            expect(msg.length).toBeGreaterThan(0);
            expect(msg).toContain('Không đủ dữ liệu');
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('PBT-5 — GenerationCache key determinism', () => {
  it('same query+projectId → same key → cache hit', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 100 }), fc.string({ maxLength: 40 }),
        (query, projectId) => {
          const cache = new GenerationCache();
          const key = GenerationCache.key(query, projectId);
          cache.set(key, { answer: 'x' });
          expect(cache.get(GenerationCache.key(query, projectId))).toEqual({ answer: 'x' });
        },
      ),
      { numRuns: 60 },
    );
  });

  it('different projectIds → different keys (cache isolation)', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 60 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        (query, p1, p2) => {
          fc.pre(p1 !== p2);
          expect(GenerationCache.key(query, p1)).not.toBe(GenerationCache.key(query, p2));
        },
      ),
      { numRuns: 60 },
    );
  });
});