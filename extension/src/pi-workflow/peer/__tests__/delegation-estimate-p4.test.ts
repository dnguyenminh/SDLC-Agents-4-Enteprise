/**
 * SA4E-445 — P4 re-decomposition by token: a scope that does not fit is split
 * by subdirectory, then by FILE, then by LINE RANGE (a single huge file).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { estimateScopeTokens, isScopeTooBig, isTaskTooBig, splitScope } from '../delegation-estimate.js';

describe('SA4E-445 P4 — token-aware scope splitting', () => {
  let root = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-est-'));
  });
  afterEach(() => {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('splits a directory scope into its sub-directories', () => {
    fs.mkdirSync(path.join(root, 'pkg', 'a'), { recursive: true });
    fs.mkdirSync(path.join(root, 'pkg', 'b'), { recursive: true });
    fs.writeFileSync(path.join(root, 'pkg', 'a', 'x.ts'), 'export const x = 1;');
    fs.writeFileSync(path.join(root, 'pkg', 'b', 'y.ts'), 'export const y = 2;');
    const parts = splitScope(root, 'pkg');
    expect(parts).toContain('pkg/a');
    expect(parts).toContain('pkg/b');
  });

  it('splits a leaf directory into per-file scopes (P4)', () => {
    fs.mkdirSync(path.join(root, 'leaf'), { recursive: true });
    fs.writeFileSync(path.join(root, 'leaf', 'one.ts'), 'export const one = 1;');
    fs.writeFileSync(path.join(root, 'leaf', 'two.ts'), 'export const two = 2;');
    const parts = splitScope(root, 'leaf');
    expect(parts).toEqual(['leaf/one.ts', 'leaf/two.ts']);
  });

  it('splits a SINGLE oversized file into line ranges (P4, §11.7)', () => {
    fs.mkdirSync(path.join(root, 'big'), { recursive: true });
    const lines = Array.from({ length: 1400 }, (_, i) => `export const v${i} = ${i};`).join('\n');
    fs.writeFileSync(path.join(root, 'big', 'huge.ts'), lines);
    const parts = splitScope(root, 'big/huge.ts');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]).toMatch(/^big\/huge\.ts#L1-\d+$/);
    expect(parts[parts.length - 1]).toMatch(/#L\d+-\d+$/);
  });

  it('keeps a small file whole', () => {
    fs.mkdirSync(path.join(root, 'small'), { recursive: true });
    fs.writeFileSync(path.join(root, 'small', 'tiny.ts'), 'export const t = 1;');
    expect(splitScope(root, 'small/tiny.ts')).toEqual(['small/tiny.ts']);
  });

  it('estimates a line-range scope from its line count, not the whole file', () => {
    fs.mkdirSync(path.join(root, 'big'), { recursive: true });
    const lines = Array.from({ length: 5000 }, (_, i) => `export const v${i} = ${i};`).join('\n');
    fs.writeFileSync(path.join(root, 'big', 'huge.ts'), lines);
    // The WHOLE file does not fit a worker window …
    expect(isScopeTooBig(root, 'big/huge.ts')).toBe(true);
    // … but a small chunk of it does.
    expect(isTaskTooBig(root, 'review big/huge.ts#L1-300')).toBe(false);
    expect(isTaskTooBig(root, 'review big/huge.ts#L1-5000')).toBe(true);
  });

  it('estimates a scope from the file bytes', () => {
    fs.mkdirSync(path.join(root, 'm'), { recursive: true });
    fs.writeFileSync(path.join(root, 'm', 'a.ts'), 'x'.repeat(40_000));
    expect(estimateScopeTokens(root, 'm')).toBeGreaterThan(2000);
  });
});
