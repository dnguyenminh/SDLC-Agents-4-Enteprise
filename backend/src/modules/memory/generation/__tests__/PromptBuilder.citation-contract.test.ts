/**
 * SA4E-462 AC3.4 — found by the real-LLM run (LM Studio, 0/3 cited answers): the prompt never told the
 * model to cite with `[entry_id]` nor showed it the entry ids, so no real answer could carry a valid citation.
 */
import { describe, it, expect } from 'vitest';
import { buildGenerationMessages, buildQueryRewritePrompt, buildSystemPrompt } from '../PromptBuilder.js';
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

  it('a truncated oversized segment still shows its entry id', () => {
    const user = buildGenerationMessages('q', [segment(9, 'x'.repeat(5000))], 50)[1].content;
    expect(user).toContain('entry_id: 9');
  });
});
