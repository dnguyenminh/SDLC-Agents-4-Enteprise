/**
 * SA4E-460 — the governed `Chunker` (split-only, TDD §5.3 / AC1.2).
 *
 * The shipped path (overlap) is UNCHANGED; the governed path splits under the
 * token + character ceiling and NEVER truncates a text.
 */
import { describe, it, expect } from 'vitest';
import { Chunker } from '../chunker.js';

describe('SA4E-460 — the governed Chunker', () => {
  it('splits a long text into several chunks — nothing is dropped', () => {
    const chunker = new Chunker(4, 0, { maxChars: 20 });
    const text = 'one two three four five six seven eight';
    const chunks = chunker.chunk(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.text).join(' ')).toBe(text);
  });

  it('keeps every character of an oversized unit (the fragment is a SPLIT)', () => {
    const chunker = new Chunker(100, 0, { maxChars: 10 });
    const unit = 'x'.repeat(25);
    const chunks = chunker.chunk(unit);
    expect(chunks.map((chunk) => chunk.text).join('')).toBe(unit);
    for (const chunk of chunks) expect(chunk.text.length).toBeLessThanOrEqual(10);
  });

  it('the INJECTED token counter decides the packing', () => {
    const counter = (text: string): number => text.length;
    const chunker = new Chunker(10, 0, { tokenCounter: counter, maxChars: 100 });
    const chunks = chunker.chunk('aaaa bbbb cccc dddd');
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(counter(chunk.text)).toBeLessThanOrEqual(10);
  });

  it('a failing token counter PROPAGATES (the gate fails closed)', () => {
    const chunker = new Chunker(10, 0, {
      tokenCounter: () => { throw new Error('tokenizer down'); },
    });
    expect(() => chunker.chunk('a text')).toThrow('tokenizer down');
  });

  it('the shipped path is UNCHANGED (the overlap semantics)', () => {
    const chunker = new Chunker(4, 2);
    const chunks = chunker.chunk('one two three four five six seven eight');
    expect(chunks[0].text).toBe('one two three four');
    expect(chunks[1].text).toBe('three four five six');
  });
});
