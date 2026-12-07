/**
 * SA4E-445 / B1 — SemanticCache: Unicode-safe keys + working invalidate().
 */
import { describe, it, expect } from 'vitest';
import { SemanticCache } from '../semantic-cache.js';

const entry = { answer: 'a', source_layer: 'document', ttl: 60000 };

describe('SemanticCache', () => {
  it('set and get', async () => {
    const c = new SemanticCache();
    await c.set('d1', 'GLOBAL', 'tóm tắt', entry);
    const e = await c.get('d1', 'GLOBAL', 'tóm tắt');
    expect(e?.answer).toBe('a');
  });

  it('keeps Vietnamese diacritics distinct (no Latin-1 mangling)', async () => {
    const c = new SemanticCache();
    await c.set('d1', 'GLOBAL', 'abc ế', entry);
    // 'ế' (U+1EBF) and 'ệ' (U+1EC7) both live outside U+00C0-U+024F: a
    // Latin-1-only sanitizer folded them into the same key.
    expect(await c.get('d1', 'GLOBAL', 'abc ệ')).toBeNull();
    expect((await c.get('d1', 'GLOBAL', 'abc ế'))?.answer).toBe('a');
  });

  it('still normalises case and punctuation', async () => {
    const c = new SemanticCache();
    await c.set('d1', 'GLOBAL', 'Tóm Tắt!', entry);
    expect((await c.get('d1', 'GLOBAL', '  tóm tắt  '))?.answer).toBe('a');
  });

  it('invalidate(docId) removes only that document entries', async () => {
    const c = new SemanticCache();
    await c.set('doc-1', 'GLOBAL', 'q1', entry);
    await c.set('doc-1', 'LOCAL', 'q2', entry);
    await c.set('doc-2', 'GLOBAL', 'q1', entry);

    await c.invalidate('doc-1');

    expect(await c.get('doc-1', 'GLOBAL', 'q1')).toBeNull();
    expect(await c.get('doc-1', 'LOCAL', 'q2')).toBeNull();
    expect((await c.get('doc-2', 'GLOBAL', 'q1'))?.answer).toBe('a');
  });

  it('invalidate(docId) is not a no-op for an unknown document', async () => {
    const c = new SemanticCache();
    await c.set('doc-1', 'GLOBAL', 'q1', entry);
    await c.invalidate('doc-unknown');
    expect((await c.get('doc-1', 'GLOBAL', 'q1'))?.answer).toBe('a');
  });
});
