/**
 * SA4E-445 Q4 — Round-2 brief self-contradiction (block-level tests)
 *
 * Tests coveredFilesBlock, buildRetrySpec, buildNeutralRetrySpec.
 */
import { describe, it, expect } from 'vitest';
import { buildRetrySpec, buildNeutralRetrySpec, coveredFilesBlock } from '../peer/delegation-specs.js';

describe('SA4E-445 Q4 — coveredFilesBlock neutral wording', () => {
  it('uses neutral wording without "do NOT re-read"', () => {
    const block = coveredFilesBlock(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(block).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
    expect(block).not.toContain('do NOT re-read these');
    expect(block).not.toContain('ALREADY CHECKED BY THE PREVIOUS ATTEMPT');
  });

  it('includes all covered files in the block', () => {
    const block = coveredFilesBlock(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(block).toContain('src/a.ts');
    expect(block).toContain('src/b.ts');
    expect(block).toContain('src/c.ts');
  });
});

describe('SA4E-445 Q4 — buildRetrySpec (true GAP)', () => {
  const spec = {
    role: 'qa-agent',
    title: 'qa-agent → src',
    scope: 'src',
    attempt: 1,
    task: 'Original task\n\nMUST cite a file you ACTUALLY read this session',
  };
  const ctx = { filesCovered: ['src/a.ts', 'src/b.ts'] };

  it('uses PREVIOUS ATTEMPT FAILED but neutral coveredFilesBlock', () => {
    const retry = buildRetrySpec(spec, 'worker failed', ctx);
    expect(retry.task).toContain('PREVIOUS ATTEMPT FAILED: worker failed');
    expect(retry.task).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
    expect(retry.task).not.toContain('do NOT re-read these');
  });
});

describe('SA4E-445 Q4 — buildNeutralRetrySpec', () => {
  const spec = {
    role: 'qa-agent',
    title: 'qa-agent → src',
    scope: 'src',
    attempt: 1,
    task: 'Original task\n\nMUST cite a file you ACTUALLY read this session',
  };
  const ctx = { filesCovered: ['src/a.ts', 'src/b.ts'] };

  it('uses neutral wording without PREVIOUS ATTEMPT FAILED', () => {
    const retry = buildNeutralRetrySpec(spec, ctx);
    expect(retry.task).not.toContain('PREVIOUS ATTEMPT FAILED');
    expect(retry.task).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
    expect(retry.task).not.toContain('do NOT re-read these');
  });
});

describe('SA4E-445 Q4 — ALREADY CHECKED deduplication', () => {
  it('block includes canonical full paths', () => {
    const filesCovered = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'a.ts', 'b.ts', 'c.ts'];
    const block = coveredFilesBlock(filesCovered);
    expect(block).toContain('src/a.ts');
    expect(block).toContain('src/b.ts');
    expect(block).toContain('src/c.ts');
  });
});