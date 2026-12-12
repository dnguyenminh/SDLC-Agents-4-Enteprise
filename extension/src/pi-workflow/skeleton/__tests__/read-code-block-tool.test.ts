/**
 * SA4E-445 — read_code_block (client-side) tests.
 * Fresh read, stale -> reindex, not indexed -> lines + reindex, path/file errors, clamping.
 *
 * SA4E-445 JJ24: every returned line carries its REAL line number (`2: line2`)
 * and the EOF notice names the lines that still follow.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { createReadCodeBlockTool, runReadCodeBlock } from '../read-code-block-tool.js';
import type { SymbolLocator } from '../symbol-locator.js';

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

function makeLocator(overrides: Partial<SymbolLocator> = {}): SymbolLocator {
  return {
    locate: vi.fn(async () => ({ rows: [], classMethods: [] })),
    extractSignatures: vi.fn(async () => []),
    fetchSymbolCorpus: vi.fn(async () => []),
    reindex: vi.fn(async () => true),
    fileMeta: vi.fn(async () => ({ found: true, content_hash: null, line_count: 3 })),
    ...overrides,
  } as unknown as SymbolLocator;
}

describe('read_code_block (SA4E-445 client-side)', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-rbc-'));
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'line1\nline2\nline3', 'utf8');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('registers with the line-range input schema', () => {
    const tool = createReadCodeBlockTool(root, makeLocator());
    expect(tool.name).toBe('read_code_block');
    expect((tool.parameters as any).properties.file_path).toBeDefined();
    expect((tool.parameters as any).properties.start_line).toBeDefined();
  });

  it('returns the requested lines when the index is fresh', async () => {
    const content = fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8');
    const locator = makeLocator({ fileMeta: vi.fn(async () => ({ found: true, content_hash: sha(content), line_count: 3 })) });
    const env = await runReadCodeBlock(root, locator, { file_path: 'src/a.ts', start_line: 2, end_line: 3 });
    expect(env.status).toBe('ok');
    if (env.status !== 'ok') return;
    expect(env.content).toBe('2: line2\n3: line3');
    expect(env.indexFresh).toBe(true);
    expect(env.reindexed).toBe(false);
    expect(locator.reindex).not.toHaveBeenCalled();
  });

  it('triggers a re-index when the index is stale (hash mismatch)', async () => {
    const locator = makeLocator({ fileMeta: vi.fn(async () => ({ found: true, content_hash: 'OLD', line_count: 3 })) });
    const env = await runReadCodeBlock(root, locator, { file_path: 'src/a.ts', start_line: 1, end_line: 2 });
    expect(env.status).toBe('ok');
    if (env.status !== 'ok') return;
    expect(env.reindexed).toBe(true);
    expect(locator.reindex).toHaveBeenCalled();
    expect(env.content).toBe('1: line1\n2: line2\n// [EOF NOT REACHED — lines 3-3 follow; read them before claiming code is missing]');
  });

  it('still returns the requested lines (indexed:false) and re-indexes when the file is not indexed', async () => {
    const locator = makeLocator({ fileMeta: vi.fn(async () => ({ found: false, content_hash: null, line_count: null })) });
    const env = await runReadCodeBlock(root, locator, { file_path: 'src/a.ts', start_line: 1, end_line: 2 });
    // SA4E-445 v2.7: never push the agent to a whole-file read.
    expect(env).toMatchObject({ status: 'ok', indexed: false, startLine: 1, endLine: 2 });
    expect(locator.reindex).toHaveBeenCalled();
  });

  it('rejects a path outside the workspace', async () => {
    const env = await runReadCodeBlock(root, makeLocator(), { file_path: '../secret.ts', start_line: 1, end_line: 2 });
    expect(env.status).toBe('error');
    if (env.status !== 'error') return;
    expect(env.code).toBe('PATH_OUTSIDE_WORKSPACE');
  });

  it('rejects a missing file with REAL LISTING and Did-you-mean hint (not misleading permissions/IO)', async () => {
    const env = await runReadCodeBlock(root, makeLocator(), { file_path: 'src/missing.ts', start_line: 1, end_line: 2 });
    expect(env.status).toBe('error');
    if (env.status !== 'error') return;
    expect(env.code).toBe('FILE_NOT_FOUND');
    expect(env.message).toContain('ENOENT');
    expect(env.message).toContain('[REAL LISTING of');
    expect(env.message).toContain('a.ts');
  });

  it('rejects invalid line args', async () => {
    const env = await runReadCodeBlock(root, makeLocator(), { file_path: 'src/a.ts', start_line: 0, end_line: 2 });
    expect(env.status).toBe('error');
    if (env.status !== 'error') return;
    expect(env.code).toBe('INVALID_ARGS');
  });

  it('clamps end_line to the file length', async () => {
    const content = fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8');
    const locator = makeLocator({ fileMeta: vi.fn(async () => ({ found: true, content_hash: sha(content), line_count: 3 })) });
    const env = await runReadCodeBlock(root, locator, { file_path: 'src/a.ts', start_line: 1, end_line: 999 });
    expect(env.status).toBe('ok');
    if (env.status !== 'ok') return;
    expect(env.content).toBe('1: line1\n2: line2\n3: line3');
  });
});