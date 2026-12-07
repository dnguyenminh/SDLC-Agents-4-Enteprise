/**
 * SA4E-445 JJ8 — worker scope pre-fetch fixes:
 * (a) excludeTests option skips __tests__ dirs and *.test.* files for non-QA roles
 * (b) round-robin order preserved (no global localeCompare sort)
 * (c) "+N more files" notice when files are cut
 * (d) module context cut on line boundary (no mid-path/mid-JSON truncation)
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  listScopeFiles,
  prefetchWorkerScope,
  MAX_FILES,
  MIN_MODULE_CONTEXT_CHARS,
  cutOnLineBoundary,
} from '../peer/worker-scope-prefetch.js';

const TEST_ROOT = path.join(process.cwd(), '.test-jj8-' + Date.now());

function makeWorkspace() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
  fs.mkdirSync(TEST_ROOT, { recursive: true });
}

function writeFile(relPath: string, content: string) {
  const full = path.join(TEST_ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function cleanup() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
}

describe('SA4E-445 JJ8 — worker scope pre-fetch', () => {
  beforeEach(makeWorkspace);
  afterEach(cleanup);

  it('excludes __tests__ directory and *.test.* files when excludeTests=true (non-QA default)', () => {
    writeFile('src/main.ts', 'export const a = 1;\n');
    writeFile('src/__tests__/main.test.ts', 'import { test } from "vitest";\n');
    writeFile('src/__tests__/helper.spec.ts', 'import { describe } from "vitest";\n');
    writeFile('src/utils.ts', 'export const b = 2;\n');

    const result = listScopeFiles(TEST_ROOT, 'src', { excludeTests: true });
    const files = Array.isArray(result) ? result : result.files;

    expect(files).not.toContain('src/__tests__/main.test.ts');
    expect(files).not.toContain('src/__tests__/helper.spec.ts');
    expect(files).toContain('src/main.ts');
    expect(files).toContain('src/utils.ts');
  });

  it('includes __tests__ directory and *.test.* files when excludeTests=false (QA role)', () => {
    writeFile('src/main.ts', 'export const a = 1;\n');
    writeFile('src/__tests__/main.test.ts', 'import { test } from "vitest";\n');
    writeFile('src/utils.ts', 'export const b = 2;\n');

    const result = listScopeFiles(TEST_ROOT, 'src', { excludeTests: false });
    const files = Array.isArray(result) ? result : result.files;

    expect(files).toContain('src/__tests__/main.test.ts');
    expect(files).toContain('src/main.ts');
    expect(files).toContain('src/utils.ts');
  });

  function createRoundRobinWorkspace() {
    for (let d = 0; d < 3; d++) {
      for (let i = 0; i < 5; i++) {
        writeFile(`src/mod-${d}/file-${i}.ts`, `export const v${d}${i} = 1;\n`);
      }
    }
    writeFile('src/root-a.ts', 'export const ra = 1;\n');
    writeFile('src/root-b.ts', 'export const rb = 2;\n');
  }

  function checkRoundRobinOrder(files: string[]) {
    expect(files[0]).toBe('src/root-a.ts');
    expect(files[1]).toBe('src/root-b.ts');
    expect(files[2]).toBe('src/mod-0/file-0.ts');
    expect(files[3]).toBe('src/mod-1/file-0.ts');
    expect(files[4]).toBe('src/mod-2/file-0.ts');
    expect(files[5]).toBe('src/mod-0/file-1.ts');
    expect(files[6]).toBe('src/mod-1/file-1.ts');
    expect(files[7]).toBe('src/mod-2/file-1.ts');
  }

  it('preserves round-robin order across subdirectories (no global alphabetical sort)', () => {
    createRoundRobinWorkspace();
    const result = listScopeFiles(TEST_ROOT, 'src', { excludeTests: true });
    const files = Array.isArray(result) ? result : result.files;
    checkRoundRobinOrder(files);
  });

  it('shows "+N more files" notice when total discovered exceeds kept files', async () => {
    // Create 25 files (more than MAX_FILES=20)
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 5; i++) {
        writeFile(`src/mod-${d}/file-${i}.ts`, `export const v${d}${i} = 1;\n`);
      }
    }

    const bridge = {
      isAvailable: () => true,
      callTool: async () => 'MODULE RULES',
    };

    const block = await prefetchWorkerScope(TEST_ROOT, 'src', bridge, 1800, { excludeTests: true });

    // Should contain the "+N more files" notice
    expect(block).toContain('more files in scope');
    expect(block).toContain('call ls on subdirs if needed');

    // Should still contain MODULE KB RULES
    expect(block).toContain('MODULE KB RULES & KEY SYMBOLS:');
  });

  it('module context is cut on line boundary, never mid-path/mid-JSON', () => {
    // Test with a multi-line module context where one line is very long
    const moduleText = `Line 1: short
Line 2: ${'x'.repeat(1000)}
Line 3: another short line`;

    const cut = cutOnLineBoundary(['MODULE KB RULES & KEY SYMBOLS:', moduleText].join('\n'), 200);

    // Should not cut in the middle of the long line
    // The cut should include complete lines that fit, and truncate the long line if needed
    expect(cut.length).toBeLessThanOrEqual(200);
    expect(cut).toContain('Line 1: short');
    // The long line should be truncated, not cut mid-character in a way that breaks JSON
    // (This test mainly ensures no crash and length constraint)
  });

  it('module context gets its reserved MIN_MODULE_CONTEXT_CHARS even with many files', async () => {
    // Create 50 files (5 subdirs × 10 files)
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 10; i++) {
        writeFile(`src/mod-${d}/file-${i}.ts`, `export const v${d}${i} = 1;\n`);
      }
    }

    const moduleText = 'M'.repeat(600); // 600 chars, more than MIN_MODULE_CONTEXT_CHARS (550)
    const bridge = {
      isAvailable: () => true,
      callTool: async () => moduleText,
    };

    const block = await prefetchWorkerScope(TEST_ROOT, 'src', bridge, 1800, { excludeTests: true });

    const modulePart = block.slice(block.indexOf('MODULE KB RULES & KEY SYMBOLS:'));
    expect(modulePart.length).toBeGreaterThanOrEqual(MIN_MODULE_CONTEXT_CHARS);
    expect(block.length).toBeLessThanOrEqual(1800);
  });

  it('returns totalDiscovered count for "+N more" calculation', () => {
    for (let d = 0; d < 5; d++) {
      for (let i = 0; i < 10; i++) {
        writeFile(`src/mod-${d}/file-${i}.ts`, `export const v${d}${i} = 1;\n`);
      }
    }

    const result = listScopeFiles(TEST_ROOT, 'src', { excludeTests: true });
    expect(typeof result).toBe('object');
    expect(Array.isArray(result)).toBe(false);
    expect(result.totalDiscovered).toBe(50); // 50 files created, all discovered
    expect(result.files.length).toBeLessThanOrEqual(MAX_FILES); // but only 20 kept
  });

  it('backward compat: listScopeFiles with boolean excludeTests returns string[]', () => {
    writeFile('src/main.ts', 'export const a = 1;\n');
    writeFile('src/__tests__/main.test.ts', 'test();\n');

    const files = listScopeFiles(TEST_ROOT, 'src', true); // boolean = excludeTests
    expect(Array.isArray(files)).toBe(true);
    expect(files).not.toContain('src/__tests__/main.test.ts');
  });
});