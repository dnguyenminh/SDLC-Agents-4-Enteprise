/**
 * SA4E-445 Vòng 2.5 — REPLAY of the COVERAGE defect (session r2).
 *
 * THE MEASURED DEFECT: the round-robin of `splitScopesBalanced` spent ONE slot
 * per FILE. With 4 roots and 8 slots each root got 3 files ⇒ the golden files
 * of the benchmark were never assigned to a worker:
 *   - `backend/src/modules/pega/expression/ExprOperators.ts:71` (the golden bug
 *     of the `expression` scope — `applyModulo` throws `DIVISION_BY_ZERO`);
 *   - `backend/src/modules/pega/semantic/analyzer-declare.ts:62` (the golden
 *     bug of the `semantic` scope).
 * The measured r2 scope split was: `interactions` | `expression/ExprFunctionName.ts`
 * | `semantic/analyzer-activity.ts` | `tasks` | `expression/ExprNodeEvaluator.ts`
 * | `semantic/analyzer-declare.ts` | `expression/ExprNodeValidator.ts` | `semantic/analyzer-flow.ts`
 * ⇒ `ExprOperators.ts` was in NEITHER list.
 *
 * THE FIX: a scope may carry an EXPLICIT file list (`<dir>#files=a.ts,b.ts`).
 * The round-robin now spends a BATCH per slot ⇒ it reaches deeper into every
 * folder and the golden files are assigned.
 *
 * The fixture is HERMETIC (a temp folder of the OS) — it mirrors the real
 * folder names + file sizes so the assertion never depends on the repository
 * content (it changes over time). ONE extra assertion re-checks the REAL
 * repository when the golden files are present.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { splitScopesBalanced } from '../peer/delegation-scopes-split.js';
import { isScopeTooBig } from '../peer/delegation-estimate-tokens.js';
import { scopeBasePath, singleFileScopePath } from '../peer/delegation-scope-single-file.js';
import { listScopeFiles } from '../peer/worker-scope-prefetch.js';
import {
  formatBatchScope, MAX_BATCH_BYTES, MAX_BATCH_FILES, parseBatchScope, stripBatchSuffix,
} from '../peer/delegation-scope-batch.js';

let ws = '';

/** The repo root (4 levels up from `extension/src/pi-workflow/__tests__`). */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

/** Write a file under the temp workspace (the parent folders are created). */
function write(rel: string, bytes = 1300): void {
  const abs = path.join(ws, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, 'x'.repeat(bytes), 'utf8');
}

/** The REAL file names of the `expression` folder (15 root files). */
const EXPRESSION_FILES = [
  'ExpressionAstBuilder.ts', 'PegaExpressionAst.ts', 'ExprNodeEvaluator.ts', 'PegaClipboardContext.ts',
  'ExprOperators.ts', 'expressionNodes.ts', 'ExprNodeValidator.ts', 'expressionTypes.ts',
  'PegaExpressionEvaluator.ts', 'PegaConstraintEvaluator.ts', 'PegaWhenEvaluator.ts', 'ExpressionParser.ts',
  'expressionStrings.ts', 'ExprReferenceResolver.ts', 'ExprFunctionName.ts',
];

/** The REAL file names of the `semantic` folder (12 root files). */
const SEMANTIC_FILES = [
  'simulator-flow.ts', 'analyzer-activity.ts', 'simulator-activity.ts', 'analyzer-flow.ts',
  'analyzer-ui.ts', 'PegaRuleSimulator.ts', 'analyzer-declare.ts', 'PegaSemanticAnalyzer.ts',
  'types.ts', 'analyzer-utils.ts', 'simulator-types.ts', 'index.ts',
];

/** The 4 benchmark roots. */
const BENCH_ROOTS = [
  'e2e/src/screenplay/interactions',
  'backend/src/modules/pega/expression',
  'backend/src/modules/pega/semantic',
  'e2e/src/screenplay/tasks',
];

/** Build the hermetic fixture that mirrors the measured r2 folders. */
function buildFixture(): void {
  for (const f of EXPRESSION_FILES) write(`backend/src/modules/pega/expression/${f}`);
  for (const f of SEMANTIC_FILES) write(`backend/src/modules/pega/semantic/${f}`);
  for (const f of ['WaitForText.ts', 'withWorkbench.ts', 'WaitUntilWorkbenchReady.ts']) {
    write(`e2e/src/screenplay/interactions/${f}`, 400);
  }
  for (const f of ['SendChatMessage.ts', 'OpenEditor.ts', 'OpenChatPanel.ts', 'RunCommand.ts', 'OpenWorkspace.ts']) {
    write(`e2e/src/screenplay/tasks/${f}`, 400);
  }
}

/** True when a scope (batch or not) covers the given workspace-relative file. */
function covers(scope: string, file: string): boolean {
  const batch = parseBatchScope(scope);
  if (!batch) return scope === file || scope === path.posix.dirname(file);
  return batch.files.includes(file);
}

describe('SA4E-445 Vòng 2.5 — the round-robin covers the GOLDEN files', () => {
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-batch-')); });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  it('MỤC 2-1: the 4-scope split covers ExprOperators.ts AND analyzer-declare.ts', () => {
    buildFixture();
    const scopes = splitScopesBalanced(ws, BENCH_ROOTS, 8, 16384);
    expect(scopes.length).toBe(8);
    expect(scopes.some((s) => covers(s, 'backend/src/modules/pega/expression/ExprOperators.ts'))).toBe(true);
    expect(scopes.some((s) => covers(s, 'backend/src/modules/pega/semantic/analyzer-declare.ts'))).toBe(true);
  });

  it('MỤC 2-2: EVERY produced scope fits one worker window', () => {
    buildFixture();
    const scopes = splitScopesBalanced(ws, BENCH_ROOTS, 8, 16384);
    for (const scope of scopes) {
      expect(isScopeTooBig(ws, scope)).toBe(false);
    }
  });

  it('MỤC 2-3: NO file of the two golden folders is dropped', () => {
    buildFixture();
    const scopes = splitScopesBalanced(ws, BENCH_ROOTS, 8, 16384);
    const covered = new Set<string>();
    for (const scope of scopes) {
      for (const f of EXPRESSION_FILES) if (covers(scope, `backend/src/modules/pega/expression/${f}`)) covered.add(f);
      for (const f of SEMANTIC_FILES) if (covers(scope, `backend/src/modules/pega/semantic/${f}`)) covered.add(f);
    }
    for (const f of EXPRESSION_FILES) expect(covered.has(f)).toBe(true);
    for (const f of SEMANTIC_FILES) expect(covered.has(f)).toBe(true);
  });

  it('MỄC 2-4 (REAL repo): the measured golden files are covered by the split', () => {
    const expr = path.join(REPO_ROOT, 'backend/src/modules/pega/expression/ExprOperators.ts');
    const sem = path.join(REPO_ROOT, 'backend/src/modules/pega/semantic/analyzer-declare.ts');
    if (!fs.existsSync(expr) || !fs.existsSync(sem)) return;
    const scopes = splitScopesBalanced(REPO_ROOT, BENCH_ROOTS, 8, 16384);
    expect(scopes.length).toBe(8);
    expect(scopes.some((s) => covers(s, 'backend/src/modules/pega/expression/ExprOperators.ts'))).toBe(true);
    expect(scopes.some((s) => covers(s, 'backend/src/modules/pega/semantic/analyzer-declare.ts'))).toBe(true);
    for (const scope of scopes) expect(isScopeTooBig(REPO_ROOT, scope)).toBe(false);
  });
});

describe('SA4E-445 Vòng 2.5 — the BATCH scope contract', () => {
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-batch-')); });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  it('MỤC 2-5: parse / format / strip the batch suffix', () => {
    const scope = formatBatchScope('dir', ['a.ts', 'b.ts']);
    expect(scope).toBe('dir#files=a.ts,b.ts');
    expect(parseBatchScope(scope)).toEqual({ baseDir: 'dir', files: ['a.ts', 'b.ts'] });
    expect(parseBatchScope('dir')).toBeNull();
    expect(parseBatchScope('dir#L1-500')).toBeNull();
    expect(stripBatchSuffix(scope)).toBe('dir');
    expect(scopeBasePath(scope)).toBe('dir');
    expect(scopeBasePath('dir#L1-500')).toBe('dir');
  });

  it('MỤC 2-6: the pre-fetch returns EXACTLY the files of the batch', () => {
    write('dir/a.ts', 100);
    write('dir/b.ts', 100);
    write('dir/c.ts', 100);
    const scope = formatBatchScope('dir', ['dir/a.ts', 'dir/b.ts']);
    const files = listScopeFiles(ws, scope, { excludeTests: true });
    const list = Array.isArray(files) ? files : files.files;
    expect(list.sort()).toEqual(['dir/a.ts', 'dir/b.ts']);
  });

  it('MỤC 2-7: a batch of ONE file is still resolvable as a single file', () => {
    write('dir/only.ts', 100);
    const scope = formatBatchScope('dir', ['dir/only.ts']);
    expect(singleFileScopePath(ws, scope)).toBe('dir/only.ts');
    const two = formatBatchScope('dir', ['dir/only.ts', 'dir/other.ts']);
    expect(singleFileScopePath(ws, two)).toBeUndefined();
  });

  it('MỤC 2-8: the batch cap is derived from the worker window', () => {
    expect(MAX_BATCH_FILES).toBeGreaterThan(0);
    expect(MAX_BATCH_BYTES).toBeGreaterThan(0);
    expect(MAX_BATCH_BYTES).toBeLessThan(15000);
  });
});
