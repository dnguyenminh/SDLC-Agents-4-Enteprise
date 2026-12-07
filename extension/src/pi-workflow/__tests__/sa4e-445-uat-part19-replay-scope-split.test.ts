/**
 * SA4E-445 PHẦN 19 — REPLAY of the scope-split defect (session `6b8fcb54`).
 *
 * THE MEASURED DEFECTS:
 *   1. the estimate (`listCodeFiles`) counted the auto-generated DECLARATION
 *      files (`*.d.ts`) and scanned the `generated/` folder ⇒ a scope was
 *      built out of `generated/PegaExprLexer.d.ts` (12 lines) instead of the
 *      real source files;
 *   2. `splitScope()` split a folder with more than ONE sub-folder into its
 *      sub-folders ONLY ⇒ every ROOT file was DROPPED — e.g.
 *      `backend/src/modules/pega/expression/ExprOperators.ts` (93 lines, a
 *      REAL bug) was NEVER reviewed.
 *
 * The fixtures are hermetic (a temp folder of the OS) — the assertions NEVER
 * depend on the real files of the repository (it changes over time).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { splitScope } from '../peer/delegation-estimate-split.js';
import {
  MAX_SMALL_TIER_MICRO_SCOPES,
  SMALL_TIER_SCOPE_FILE_THRESHOLD,
  splitOversizedScopes,
  splitScopesBalanced,
} from '../peer/delegation-scopes-split.js';
import { listCodeFiles } from '../peer/delegation-estimate-files.js';

let ws = '';

/** Write a file under the temp workspace (the parent folders are created). */
function write(rel: string, content = 'export const v = 1;\n'): void {
  const abs = path.join(ws, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

/** Write `count` source files under `dir` (one folder per `perDir` files). */
function writeMany(dir: string, count: number, perDir = 10): void {
  for (let i = 0; i < count; i++) {
    write(`${dir}/mod-${Math.floor(i / perDir)}/file-${i}.ts`);
  }
}

describe('SA4E-445 MỤC 2a — the scope split never drops a ROOT file', () => {
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-scope-')); });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  it('MỤC 2a-1: the ROOT file of the split folder is NOT lost', () => {
    write('scope/ExprOperators.ts');
    write('scope/sub/a.ts');
    write('scope/sub/b.ts');
    const scopes = splitScope(ws, 'scope');
    expect(scopes).toContain('scope/ExprOperators.ts');
    expect(scopes.some((s) => s.startsWith('scope/sub'))).toBe(true);
  });

  it('MỤC 2a-1b: the ROOT file survives the MULTI-sub-folder split (the measured bug)', () => {
    write('scope/ExprOperators.ts');
    write('scope/expr/A.ts');
    write('scope/parser/B.ts');
    const scopes = splitScope(ws, 'scope');
    // The bug: `subdirs.length > 1` returned the sub-folders ONLY.
    expect(scopes).toContain('scope/ExprOperators.ts');
    expect(scopes).toContain('scope/expr');
    expect(scopes).toContain('scope/parser');
  });

  it('MỤC 2a-2: NO scope holds a `generated/` folder or a `.d.ts` file', () => {
    write('scope/generated/PegaExprLexer.d.ts');
    write('scope/keep.ts');
    const scopes = splitScope(ws, 'scope');
    for (const scope of scopes) {
      expect(scope).not.toContain('generated/');
      expect(scope).not.toContain('.d.ts');
    }
    expect(scopes).toContain('scope/keep.ts');
  });

  it('MỤC 2a-3: the ROOT file survives when the only other file is a generated declaration', () => {
    write('scope/root.ts');
    write('scope/generated/x.d.ts');
    const scopes = splitScope(ws, 'scope');
    expect(scopes).toContain('scope/root.ts');
    for (const scope of scopes) {
      expect(scope).not.toContain('generated/');
      expect(scope).not.toContain('.d.ts');
    }
  });

  it('MỤC 2a-4: the ESTIMATE and the SPLIT share ONE file rule', () => {
    write('scope/keep.ts');
    write('scope/types.d.ts');
    write('scope/generated/PegaExprLexer.d.ts');
    write('scope/mod/a.ts');
    const files = listCodeFiles(path.join(ws, 'scope'));
    expect(files.map((f) => path.basename(f)).sort()).toEqual(['a.ts', 'keep.ts']);
  });
});

describe('SA4E-445 MỤC 2a — the small-tier split keeps EVERY root and honours the cap', () => {
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-scope-')); });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  it('MỤC 2a-5: splitScopesBalanced keeps EVERY root (≤ 8 scopes)', () => {
    writeMany('backend/src', 40);
    writeMany('extension/src', 40);
    writeMany('e2e/src', 4, 1);
    const scopes = splitScopesBalanced(ws, ['backend/src', 'e2e/src', 'extension/src'], 8, 16384);
    expect(scopes.length).toBeGreaterThan(0);
    expect(scopes.length).toBeLessThanOrEqual(8);
    expect(scopes.some((s) => s.startsWith('backend/src/'))).toBe(true);
    expect(scopes.some((s) => s.startsWith('extension/src/'))).toBe(true);
    expect(scopes.some((s) => s === 'e2e/src' || s.startsWith('e2e/src/'))).toBe(true);
  });

  it('MỤC 2a-6: splitOversizedScopes keeps EVERY scope under the small-tier threshold', () => {
    writeMany('wide', 40);
    const scopes = splitOversizedScopes(ws, ['wide'], 16384);
    expect(scopes.length).toBeGreaterThan(1);
    expect(scopes).not.toContain('wide');
    for (const scope of scopes) {
      expect(listCodeFiles(path.join(ws, scope)).length).toBeLessThanOrEqual(SMALL_TIER_SCOPE_FILE_THRESHOLD);
    }
  });

  it('MỤC 2a-7: the cap keeps the ROOT files FIRST (deterministic cut)', () => {
    for (let i = 0; i < 8; i++) write(`wide/root-${i}.ts`);
    for (let d = 0; d < 3; d++) writeMany(`wide/mod-${d}`, 12, 12);
    const scopes = splitOversizedScopes(ws, ['wide'], 16384);
    expect(scopes.length).toBeLessThanOrEqual(MAX_SMALL_TIER_MICRO_SCOPES);
    // THE CAP RULE: the ROOT files come first ⇒ the first 6 survive.
    expect(scopes).toContain('wide/root-0.ts');
    expect(scopes).toContain('wide/root-5.ts');
    expect(scopes.filter((s) => s.startsWith('wide/root-'))).toHaveLength(MAX_SMALL_TIER_MICRO_SCOPES);
  });
});
