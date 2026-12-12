/** A2: read-dedupe cache key normalization and invalidation. */
import { describe, it, expect } from 'vitest';
import { ReadDedupeCache } from '../read-dedupe-cache.js';
import type { ReadRecord } from '../models/tool-feedback.js';

const rec = (p: string): ReadRecord => ({ toolCallId: 'c1', ordinal: 1, path: p, lines: 3, textLength: 10, mtimeMs: 1 });
const root = process.platform === 'win32' ? 'C:\\ws' : '/ws';

describe('ReadDedupeCache', () => {
  it('matches the same path written with / and \\ and different case-insensitive form', () => {
    const c = new ReadDedupeCache(root);
    c.record('read', { path: 'src/A.ts' }, rec('src/A.ts'));
    expect(c.lookup('read', { path: 'src\\a.ts' })).toBeDefined();
  });
  it('different offset/limit is a different key', () => {
    const c = new ReadDedupeCache(root);
    c.record('read', { path: 'a.ts', offset: 1, limit: 10 }, rec('a.ts'));
    expect(c.lookup('read', { path: 'a.ts', offset: 11, limit: 10 })).toBeUndefined();
    expect(c.lookup('read', { path: 'a.ts', offset: 1, limit: 10 })).toBeDefined();
  });
  it('read_code_block keys on file_path + line range', () => {
    const c = new ReadDedupeCache(root);
    c.record('read_code_block', { file_path: 'a.ts', start_line: 1, end_line: 5 }, rec('a.ts'));
    expect(c.lookup('read_code_block', { file_path: 'a.ts', start_line: 1, end_line: 6 })).toBeUndefined();
    expect(c.lookup('read_code_block', { file_path: 'a.ts', start_line: 1, end_line: 5 })).toBeDefined();
  });
  it('invalidatePath drops all records of that file; reset clears all', () => {
    const c = new ReadDedupeCache(root);
    c.record('read', { path: 'a.ts' }, rec('a.ts'));
    c.record('read', { path: 'a.ts', offset: 2 }, rec('a.ts'));
    c.record('read', { path: 'b.ts' }, rec('b.ts'));
    c.invalidatePath('a.ts');
    expect(c.entries()).toHaveLength(1);
    c.reset();
    expect(c.entries()).toHaveLength(0);
  });
  it('unusable input yields no key', () => {
    const c = new ReadDedupeCache(root);
    expect(c.lookup('read', {})).toBeUndefined();
  });
});
