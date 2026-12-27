/**
 * SA4E-459 — citation verification tiers.
 * Primary tier stays STRICTLY verbatim; secondary entity/number overlap tier
 * accepts cross-language / paraphrased answers ONLY with a real in-context
 * entry_id AND strict verifiable shared evidence. Hallucinated citations fail.
 */
import { describe, it, expect } from 'vitest';
import { CitationExtractor } from '../CitationExtractor.js';
import { verifiableTokens, entityOverlapEvidence } from '../citation-evidence.js';
import { segment } from './gen-fixtures.js';

const FACT_EN = 'The generation cache TTL is 300 seconds for every answer in the project.';
const extractor = new CitationExtractor();

describe('CitationExtractor — primary verbatim tier (unchanged)', () => {
  it('accepts an exact verbatim quote with matchType=verbatim', () => {
    const answer = `${FACT_EN} [42].`;
    const out = extractor.extractAndValidate(answer, [segment(42, FACT_EN)]);
    expect(out.valid).toHaveLength(1);
    expect(out.valid[0].entryId).toBe(42);
    expect(out.valid[0].matchType).toBe('verbatim');
    expect(out.invalid).toHaveLength(0);
  });
});

describe('CitationExtractor — secondary entity/number tier (SA4E-459)', () => {
  it('accepts a Vietnamese paraphrase of an English fact citing a real entry_id', () => {
    const answer = 'Cache của generation có thời gian sống là 300 giây [42].';
    const out = extractor.extractAndValidate(answer, [segment(42, FACT_EN)]);
    expect(out.valid).toHaveLength(1);
    expect(out.valid[0].entryId).toBe(42);
    expect(out.valid[0].matchType).toBe('entity_overlap');
    // Stored quote is a VERBATIM sentence from the segment (auditable).
    expect(FACT_EN).toContain(out.valid[0].quote);
    expect(out.cleanedAnswer).toContain('[42]');
  });

  it('accepts a cross-language EN answer citing a Vietnamese corpus segment', () => {
    const factVi = 'Thời gian sống (TTL) của cache generation là 300 giây cho mọi câu trả lời.';
    const answer = 'The generation cache TTL is 300 seconds [7].';
    const out = extractor.extractAndValidate(answer, [segment(7, factVi)]);
    expect(out.valid).toHaveLength(1);
    expect(out.valid[0].matchType).toBe('entity_overlap');
    expect(factVi).toContain(out.valid[0].quote);
  });

  it('accepts technical identifier + number overlap (code docs)', () => {
    const fact = 'Set GENERATION_CACHE_TTL_SECONDS to 300 in web-ingest.yaml.';
    const answer = 'Cấu hình GENERATION_CACHE_TTL_SECONDS = 300 [11].';
    const out = extractor.extractAndValidate(answer, [segment(11, fact)]);
    expect(out.valid).toHaveLength(1);
    expect(out.valid[0].matchType).toBe('entity_overlap');
  });
});

describe('CitationExtractor — strict rejection (zero hallucination)', () => {
  it('rejects an unknown entry_id even when the wording matches', () => {
    const answer = `${FACT_EN} [999].`;
    const out = extractor.extractAndValidate(answer, [segment(42, FACT_EN)]);
    expect(out.valid).toHaveLength(0);
    expect(out.invalid).toHaveLength(1);
    expect(out.invalid[0].reason).toBe('not_in_context');
    expect(out.cleanedAnswer).not.toContain('[999]');
  });

  it('rejects a real entry_id with ZERO shared verifiable tokens', () => {
    const answer = 'Audit log retention is 90 days for every project [42].';
    const out = extractor.extractAndValidate(answer, [segment(42, FACT_EN)]);
    expect(out.valid).toHaveLength(0);
    expect(out.invalid[0].reason).toBe('quote_not_found');
    expect(out.cleanedAnswer).not.toContain('[42]');
  });

  it('rejects a single shared weak word (no strong number/identifier evidence)', () => {
    const answer = 'The project has a cache [42].';
    const out = extractor.extractAndValidate(answer, [segment(42, FACT_EN)]);
    expect(out.valid).toHaveLength(0);
  });

  it('verifiableTokens excludes stopwords and keeps numbers/identifiers', () => {
    const t = verifiableTokens('The cache TTL is 300 in GENERATION_CACHE_TTL_SECONDS.');
    expect(t.strong.has('300')).toBe(true);
    expect(t.strong.has('generation_cache_ttl_seconds')).toBe(true);
    expect(t.words.has('cache')).toBe(true);
    expect(t.words.has('the')).toBe(false);
  });

  it('entityOverlapEvidence returns null on empty overlap', () => {
    expect(entityOverlapEvidence('Audit log retention is 90 days.', FACT_EN)).toBeNull();
  });
});
