/**
 * SA4E-445 Vòng 2.5 — the RUNTIME half of the SM AC-check (M2 / M3 / M4).
 *
 * The source-text half lives in
 * `documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs` (it runs with plain
 * `node`). This file runs the REAL modules (the `vscode` import needs the
 * vitest alias) and asserts the MEASURED defects of UAT r2 are gone.
 *
 * It is written by the SM — it does NOT reuse the agents' own test helpers.
 * The M5 half lives in `sa4e-445-uat-vong25-ac-check-m5.test.ts` (the repo
 * standard keeps every file inside 200 lines).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatBatchScope, groupFilesIntoBatches, MAX_BATCH_FILES, parseBatchScope, stripBatchSuffix,
} from '../peer/delegation-scope-batch.js';
import { groupScopeUnits } from '../peer/delegation-scope-units.js';
import { splitScopesBalanced } from '../peer/delegation-scopes-split.js';
import { extractCitations } from '../peer/finding-citations.js';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { buildAsyncSummary } from '../peer/spawn-async-report.js';
import { buildInitialSpecs } from '../peer/delegation-specs.js';
import { generateSubagentBrief } from '../peer/subagent-prompt.js';
import { buildLeafWorkerSystemPrompt, LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';
import {
  coordinatorLanguageLine, noteCoordinatorLanguage, REPORT_LANGUAGE_HEADER,
} from '../peer/coordinator-language.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../peer/findings-directive.js';
import { GOLDEN, filesOfUnits, repoRoot, scopeCovers } from './sa4e-445-vong25-ac-fixtures.js';

const REPO = repoRoot();
const EXPR_DIR = path.join(REPO, 'backend', 'src', 'modules', 'pega', 'expression');
/** The .ts files of the expression folder (the folder the r2 run dropped). */
const EXPR_FILES = (): string[] => fs.readdirSync(EXPR_DIR).filter((f) => f.endsWith('.ts'))
  .map((f) => `backend/src/modules/pega/expression/${f}`);

describe('SA4E-445 Vòng 2.5 — M2 (runtime): the coverage scope batch reaches the golden files', () => {
  it('M2-R1 the batch scope round-trips (parse → format → strip)', () => {
    const scope = formatBatchScope('backend/src/modules/pega/expression', ['a.ts', 'b.ts']);
    expect(scope).toBe('backend/src/modules/pega/expression#files=a.ts,b.ts');
    expect(parseBatchScope(scope)?.files).toEqual(['a.ts', 'b.ts']);
    expect(parseBatchScope(scope)?.baseDir).toBe('backend/src/modules/pega/expression');
    expect(stripBatchSuffix(scope)).toBe('backend/src/modules/pega/expression');
  });

  it('M2-R2 every file of the folder is allocated EXACTLY once', () => {
    const files = EXPR_FILES();
    const flat = filesOfUnits(groupScopeUnits(REPO, files));
    expect(flat.length).toBe(files.length);
    expect(new Set(flat).size).toBe(files.length);
  });

  it('M2-R3 every batch holds at most MAX_BATCH_FILES files', () => {
    for (const unit of groupScopeUnits(REPO, EXPR_FILES())) {
      const batch = parseBatchScope(unit[0]);
      expect(batch ? batch.files.length : 1).toBeLessThanOrEqual(MAX_BATCH_FILES);
    }
  });

  it('M2-R4 the batch groups the files by DESCENDING size', () => {
    const abs = fs.readdirSync(EXPR_DIR).filter((f) => f.endsWith('.ts')).map((f) => path.join(EXPR_DIR, f));
    const batches = groupFilesIntoBatches(REPO, 'backend/src/modules/pega/expression', abs);
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) {
      const sizes = parseBatchScope(batch)!.files.map((rel) => fs.statSync(path.join(REPO, rel)).size);
      expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    }
  });

  it('M2-R5 THE MEASURED DEFECT: every golden file is COVERED by a worker scope', () => {
    const roots = [
      'e2e/src/screenplay/interactions',
      'backend/src/modules/pega/expression',
      'backend/src/modules/pega/semantic',
      'e2e/src/screenplay/tasks',
    ];
    const scopes = splitScopesBalanced(REPO, roots, 8, 16384);
    for (const golden of GOLDEN) {
      expect(scopes.some((scope) => scopeCovers(scope, golden))).toBe(true);
    }
  });

  it('M2-R6 the split folders reach their golden file as an EXPLICIT batch entry', () => {
    const scopes = splitScopesBalanced(REPO, [
      'backend/src/modules/pega/expression',
      'backend/src/modules/pega/semantic',
    ], 8, 16384);
    const files = scopes.flatMap((s) => parseBatchScope(s)?.files ?? []);
    expect(files).toContain('backend/src/modules/pega/expression/ExprOperators.ts');
    expect(files).toContain('backend/src/modules/pega/semantic/analyzer-declare.ts');
  });
});

describe('SA4E-445 Vòng 2.5 — M3 (runtime): the pxVal false-rejection is gone', () => {
  /** The REAL worker text (tab fe2d5302 — the `pxVal` sentence is verbatim). */
  const REPLAY_1 =
    '1. Duplicate data-flow entry: `backend/src/modules/pega/semantic/analyzer-declare.ts:21-27` — the loop pushes one entry per input and then pushes an aggregate entry with the same transform/output.\n\n'
    + '   - analyzer-declare.ts:22 — extractPropertyRefs only matches dotted refs (/\\.\\w+/); bare identifiers (e.g. `pxVal` without a dot) are never captured as inputs, so such declarations drop ALL data-flow entries. Verified by reading analyzer-utils.ts:14.';

  it('M3-R1 an illustrative token is NOT a symbol citation', () => {
    expect(extractCitations(REPLAY_1).symbols).not.toContain('pxVal');
  });

  it('M3-R2 a REAL symbol is still cited', () => {
    expect(extractCitations('The call to `applyModulo` throws.').symbols).toContain('applyModulo');
  });

  it('M3-R3 the file citation of the same text survives', () => {
    expect(extractCitations(REPLAY_1).files).toContain('backend/src/modules/pega/semantic/analyzer-declare.ts');
  });
});

describe('SA4E-445 Vòng 2.5 — M4 (runtime): the coordinator reports in the language of the request', () => {
  it('M4-R1 a Vietnamese request ⇒ the language line', () => {
    noteCoordinatorLanguage('tab-vi', 'hãy review và tìm bug thật trong repo');
    const line = coordinatorLanguageLine('tab-vi');
    expect(line).toContain(REPORT_LANGUAGE_HEADER);
    expect(line).toContain('VIETNAMESE');
  });

  it('M4-R2 an English request ⇒ NO language line (the language follows the request)', () => {
    noteCoordinatorLanguage('tab-en', 'review the repository and find real bugs');
    expect(coordinatorLanguageLine('tab-en')).toBeUndefined();
  });

  it('M4-R3 the BLOCKING summary carries the line AFTER the directive', () => {
    const summary = buildRoundsSummary([], 'DIRECTIVE-MARKER', [], '[REPORT LANGUAGE] VIETNAMESE');
    expect(summary).toContain('DIRECTIVE-MARKER');
    expect(summary.indexOf('DIRECTIVE-MARKER')).toBeLessThan(summary.indexOf(REPORT_LANGUAGE_HEADER));
  });

  it('M4-R4 the ASYNC summary carries the line AFTER the directive', () => {
    const summary = buildAsyncSummary(1, 1, ['- a → b'], '[REPORT LANGUAGE] VIETNAMESE');
    expect(summary.indexOf(WORKER_FINDINGS_VERIFY_DIRECTIVE)).toBeLessThan(summary.indexOf(REPORT_LANGUAGE_HEADER));
  });

  it('M4-R5 the QA runtime-check rule reaches the qa-agent ONLY', () => {
    const qa = buildInitialSpecs('task', ['qa-agent']);
    expect(qa[0].task).toMatch(/GUARD paths/);
    expect(qa[0].task).toMatch(/timeout\/deadline/);
    expect(qa[0].task).toMatch(/the exact trigger/);
    expect(qa[0].task).toMatch(/report FINDINGS: 0/);
    const dev = buildInitialSpecs('task', ['dev-agent']);
    expect(dev[0].task).not.toMatch(/GUARD paths/);
    expect(dev[0].task).not.toMatch(/report FINDINGS: 0/);
  });

  it('M4-R6 the directive stays pinned (≤ 1.200 chars) — the language is NOT buried in it', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
  });

  it('M4-R7 the 16K leaf loadout stays inside the PINNED 8.400-char budget', async () => {
    const spec = buildInitialSpecs('Review the auth module.', ['qa-agent'], ['e2e/src'])[0];
    const brief = await generateSubagentBrief(undefined, { role: 'qa-agent', task: spec.task });
    const sections = LEAF_WORKER_PREAMBLE.length
      + buildLeafWorkerSystemPrompt('/ws', 'qa-agent').length
      + 266 + 54;
    expect(sections + 4350 + brief.length).toBeLessThanOrEqual(8400);
  });
});

