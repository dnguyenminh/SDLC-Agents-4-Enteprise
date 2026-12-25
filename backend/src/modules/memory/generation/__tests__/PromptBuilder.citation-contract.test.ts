/**
 * SA4E-462 AC3.4 — found by the real-LLM run (LM Studio, 0/3 cited answers): the prompt never told the
 * model to cite with `[entry_id]` nor showed it the entry ids, so no real answer could carry a valid citation.
 */
import { describe, it, expect } from 'vitest';
import { boundaryTrim, buildContextBlock, buildGenerationMessages, buildQueryRewritePrompt, buildSystemPrompt } from '../PromptBuilder.js';
import { estimateTokens } from '../types.js';
import { CHARS_PER_TOKEN } from '../../../../engine/context/token-budget-manager.js';
import { segment } from './gen-fixtures.js';

describe('PromptBuilder citation contract (FSD §Prompt: "Cite sources using [entry_id]")', () => {
  it('the system prompt instructs the model to cite with [entry_id] markers', () => {
    expect(buildSystemPrompt()).toMatch(/\[entry_id\]/);
  });

  it('every context segment shows its entry id so the model can cite it', () => {
    const user = buildGenerationMessages('q', [segment(42), segment(77)], 2000)[1].content;
    expect(user).toContain('entry_id: 42');
    expect(user).toContain('entry_id: 77');
  });

  // SA4E-470 real-LLM finding: without guidance the model rewrote Vietnamese into the same Vietnamese words (0/3).
  it('the rewrite prompt asks for the document wording incl. English technical terms, kept short', () => {
    const prompt = buildQueryRewritePrompt('q', 'tệp');
    expect(prompt).toMatch(/tiếng Anh/);
    expect(prompt).toMatch(/tối đa 8 từ khóa/);
  });

  it('a truncated oversized segment still shows its entry id and source label', () => {
    const user = buildGenerationMessages('q', [segment(9, 'x'.repeat(5000))], 50)[1].content;
    expect(user).toContain('entry_id: 9');
    expect(user).toMatch(/\[Source:/);
  });

  it('truncation uses the shared conservative ~3 chars/token ratio, never char/4', () => {
    // 300-token budget × 4 would accept ~1200 chars; the safe ratio accepts ~900.
    const body = 'X'.repeat(1200);
    const block = buildContextBlock([segment(12, body)], 300);
    expect(block).toContain('entry_id: 12');
    expect(estimateTokens(block)).toBeLessThanOrEqual(300);
    expect(CHARS_PER_TOKEN).toBe(3);
    expect(block.length).toBeLessThan(1200);
  });

  it('boundaryTrim never cuts mid-word on Vietnamese prose or code identifiers', () => {
    const vi = 'Cấu hình bộ nhớ đệm generation_cache_ttl_seconds được thiết lập trong PromptBuilder.ts.\nDòng tiếp theo bị cắt ngang';
    const cut = boundaryTrim(vi.slice(0, 75));
    expect(cut).toBe(vi.slice(0, 75).replace(/\s+\S*$/, ''));
    expect(cut.endsWith(' ')).toBe(false);
    const code = 'export function buildContextBlock(segments, budgetTokens) {\n  return truncated_line';
    expect(boundaryTrim(code)).toBe('export function buildContextBlock(segments, budgetTokens) {');
  });

  it('buildContextBlock keeps every segment within the 16K budget (dense VI + code)', () => {
    const segs = [
      segment(1, 'Bộ nhớ đệm cho generation có TTL là 300 giây. '.repeat(40)),
      segment(2, 'const GENERATION_CACHE_TTL = 300; // giây\n'.repeat(40)),
    ];
    const block = buildContextBlock(segs, 1200);
    expect(estimateTokens(block)).toBeLessThanOrEqual(1200);
    expect(block).toContain('entry_id: 1');
  });
});
