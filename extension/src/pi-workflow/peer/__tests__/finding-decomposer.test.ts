/**
 * EBV — Decomposer: deterministic split (no LLM); citation-less prose dropped;
 * table rows / bold findings kept; bounded to MAX_FINDINGS.
 */
import { describe, it, expect } from 'vitest';
import { decompose, MAX_FINDINGS } from '../finding-decomposer.js';

describe('finding-decomposer', () => {
  it('splits a summary table into one finding per row (with citations)', () => {
    const report = [
      '# Security Assessment Report',
      '## Summary',
      '| # | Vulnerability | Severity | File:Line |',
      '| 1 | JWT not verified | Critical | backend/src/a.ts:10-20 |',
      '| 2 | Missing CSRF | High | backend/src/b.ts:5-9 |',
    ].join('\n');
    const out = decompose(report);
    expect(out.length).toBe(2);
    expect(out[0]!.citations).toContain('backend/src/a.ts');
    expect(out[1]!.citations).toContain('backend/src/b.ts');
  });

  it('drops prose blocks without citations (scope / methodology)', () => {
    const report = '## Scope\nThis is a review of the backend.\n## Methodology\nStatic review only.';
    expect(decompose(report)).toEqual([]);
  });

  it('keeps a bold "Finding" block even without a citation (→ unverifiable later)', () => {
    const out = decompose('**Finding 1: something** with no path.');
    expect(out.length).toBe(1);
    expect(out[0]!.citations).toEqual([]);
  });

  it('is bounded to MAX_FINDINGS', () => {
    const rows = Array.from({ length: MAX_FINDINGS + 5 }, (_, i) => `| ${i + 1} | v | s | backend/src/f${i}.ts:1-2 |`);
    expect(decompose(rows.join('\n')).length).toBe(MAX_FINDINGS);
  });

  it('is deterministic (same input ⇒ same output)', () => {
    const r = '| 1 | v | s | backend/src/a.ts:1-2 |';
    // `updatedAt` is a WALL-CLOCK stamp (`new Date().toISOString()`), not part of
    // the decomposition ⇒ the comparison covers the DECIDED fields. The old
    // form compared the whole object ⇒ it FAILED whenever the two calls fell
    // on two different milliseconds (a latent flake, seen in the SA4E-445
    // full-vitest run of 2026-12-12).
    const decided = (rows: ReturnType<typeof decompose>) =>
      rows.map(({ updatedAt: _updatedAt, ...rest }) => rest);
    expect(decided(decompose(r))).toEqual(decided(decompose(r)));
  });
});