/** SA4E-459 Wave A — kbRag resolver + store: env > admin > default, invalid env ignored with a warning. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { resolveKbRag } from '../kb-rag-resolver.js';
import { HYBRID_SEARCH_DEFAULT, validateKbRagValue } from '../kb-rag-schema.js';
import { applyKbRagChange, getKbRag, getKbRagResolution, setKbRagForTest } from '../kb-rag-store.js';

describe('kb-rag resolver precedence', () => {
  it('SA4E-461: the shipped default is literally ON', () => {
    expect(HYBRID_SEARCH_DEFAULT).toBe(true);
    expect(resolveKbRag({}, {}).values.hybridSearchEnabled).toBe(true);
  });
  it('default when nothing is set', () => {
    const r = resolveKbRag({}, {});
    expect(r.values.hybridSearchEnabled).toBe(HYBRID_SEARCH_DEFAULT);
    expect(r.meta.hybridSearchEnabled).toMatchObject({ source: 'default', locked: false, requiresRestart: false });
  });
  it('admin value beats default', () => {
    const r = resolveKbRag({}, { hybridSearchEnabled: String(!HYBRID_SEARCH_DEFAULT) });
    expect(r.values.hybridSearchEnabled).toBe(!HYBRID_SEARCH_DEFAULT);
    expect(r.meta.hybridSearchEnabled.source).toBe('admin');
  });
  it.each([['1', true], ['true', true], ['0', false], ['FALSE', false]])('env %s beats admin and locks the key', (raw, expected) => {
    const r = resolveKbRag({ KB_HYBRID_SEARCH_ENABLED: raw }, { hybridSearchEnabled: String(!expected) });
    expect(r.values.hybridSearchEnabled).toBe(expected);
    expect(r.meta.hybridSearchEnabled).toMatchObject({ source: 'env', locked: true });
  });
  it('invalid env is ignored with a warning and falls through to admin', () => {
    const warn = vi.fn();
    const r = resolveKbRag({ KB_HYBRID_SEARCH_ENABLED: 'maybe' }, { hybridSearchEnabled: 'false' }, warn);
    expect(r.values.hybridSearchEnabled).toBe(false);
    expect(r.meta.hybridSearchEnabled.source).toBe('admin');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('KB_HYBRID_SEARCH_ENABLED'));
  });
  it('validateKbRagValue rejects unknown keys and non-boolean values', () => {
    expect(validateKbRagValue('nope', true).ok).toBe(false);
    expect(validateKbRagValue('hybridSearchEnabled', 'maybe').ok).toBe(false);
    expect(validateKbRagValue('hybridSearchEnabled', 'true')).toEqual({ ok: true, value: true });
  });
});

describe('kb-rag store', () => {
  const saved = process.env.KB_HYBRID_SEARCH_ENABLED;
  afterEach(() => {
    if (saved === undefined) delete process.env.KB_HYBRID_SEARCH_ENABLED; else process.env.KB_HYBRID_SEARCH_ENABLED = saved;
    setKbRagForTest(null);
  });
  it('applyKbRagChange updates the sync getter; empty value clears the override', () => {
    delete process.env.KB_HYBRID_SEARCH_ENABLED;
    setKbRagForTest({});
    applyKbRagChange('hybridSearchEnabled', false);
    expect(getKbRag().hybridSearchEnabled).toBe(false);
    applyKbRagChange('hybridSearchEnabled', true);
    expect(getKbRag().hybridSearchEnabled).toBe(true);
    applyKbRagChange('hybridSearchEnabled', '');
    expect(getKbRagResolution().meta.hybridSearchEnabled.source).toBe('default');
  });
  it('env set at runtime wins over the store', () => {
    setKbRagForTest({ hybridSearchEnabled: 'true' });
    process.env.KB_HYBRID_SEARCH_ENABLED = '0';
    expect(getKbRagResolution().values.hybridSearchEnabled).toBe(false);
    expect(getKbRagResolution().meta.hybridSearchEnabled.locked).toBe(true);
  });
});
