/**
 * SA4E-462 AC3.4 — found by the real-LLM run: an answer "…300 seconds [1]." whose marker is invalid was
 * shown to the user as "…300 seconds ." (a gap left before the punctuation by the stripped marker).
 */
import { describe, it, expect } from 'vitest';
import { CitationExtractor } from '../CitationExtractor.js';
import { segment } from './gen-fixtures.js';

describe('CitationExtractor — cleaned answer after a stripped marker', () => {
  it('leaves no space before the punctuation the marker preceded', () => {
    const out = new CitationExtractor().extractAndValidate('The cache keeps an answer for 300 seconds [1].', [segment(1)]);
    expect(out.valid).toHaveLength(0);
    expect(out.cleanedAnswer).toBe('The cache keeps an answer for 300 seconds.');
  });

  it('keeps a valid trailing marker untouched', () => {
    const fact = 'The generation cache TTL is 300 seconds for every answer in the project.';
    const out = new CitationExtractor().extractAndValidate(`${fact} [1]`, [segment(1, fact)]);
    expect(out.valid).toHaveLength(1);
    expect(out.cleanedAnswer).toBe(`${fact} [1]`);
  });
});
