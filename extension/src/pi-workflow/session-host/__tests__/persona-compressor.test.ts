/**
 * SA4E-445 — LLM-based persona compression tests.
 */
import { describe, it, expect, vi } from 'vitest';
import { compressPersona, estimatePersonaTokens } from '../persona-compressor.js';

describe('SA4E-445 compressPersona', () => {
  it('returns the persona unchanged when it already fits', async () => {
    const persona = 'You are a small agent.';
    const llm = { chat: vi.fn() };
    const out = await compressPersona(persona, 1000, llm as never);
    expect(out).toBe(persona);
    expect(llm.chat).not.toHaveBeenCalled();
  });

  it('uses the LLM to compress a large persona', async () => {
    const persona = 'x'.repeat(40000); // ~10K tokens
    const llm = { chat: vi.fn(async () => 'ROLE: reviewer. RULES: be concise.') };
    const out = await compressPersona(persona, 1000, llm as never);
    expect(out).toBe('ROLE: reviewer. RULES: be concise.');
    expect(llm.chat).toHaveBeenCalledTimes(1);
  });

  it('caches the compressed result (LLM called once)', async () => {
    const persona = 'y'.repeat(40000);
    const llm = { chat: vi.fn(async () => 'compressed persona') };
    await compressPersona(persona, 1000, llm as never);
    await compressPersona(persona, 1000, llm as never);
    expect(llm.chat).toHaveBeenCalledTimes(1);
  });

  it('falls back to truncation when no LLM is wired', async () => {
    const persona = 'z'.repeat(40000);
    const out = await compressPersona(persona, 1000, undefined);
    expect(out.length).toBeLessThan(persona.length);
    expect(out).toContain('truncated');
  });
  it('truncation honors a small target (no 2000-char floor)', async () => {
    const out = await compressPersona('q'.repeat(40000), 450, undefined);
    expect(out.split('\n')[0]!.length).toBe(450 * 4);
  });

  it('estimatePersonaTokens approximates chars/4', () => {
    expect(estimatePersonaTokens('abcd')).toBe(1);
    expect(estimatePersonaTokens('a'.repeat(400))).toBe(100);
  });
});