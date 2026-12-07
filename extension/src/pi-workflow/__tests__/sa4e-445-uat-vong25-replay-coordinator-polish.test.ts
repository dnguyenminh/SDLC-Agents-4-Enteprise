/**
 * SA4E-445 Vòng 2.5 — REPLAY of the COORDINATOR defects (session r2).
 *
 * THE MEASURED DEFECTS:
 *   1. the `[VERIFIED FINDINGS]` block cited the WRONG file — the entry
 *      `#653347` really holds `ExprNodeEvaluator.ts:41-43/51-52/104` but the
 *      block showed `ExprNodeValidator.ts:56-57` (the FIRST citation of the
 *      body was a SECONDARY mention);
 *   2. the FINAL report was written in ENGLISH although the ORIGINAL USER
 *      REQUEST was Vietnamese ⇒ rule (7) of the coordinator directive was
 *      ignored;
 *   3. the `qa-agent` reported a defect on a symbol that does not exist in the
 *      repo (`pxVal`) and missed the golden defect of its scope ⇒ the QA
 *      worker had no contract that requires a PROVABLE trigger.
 *
 * The fixtures are hermetic (a temp folder of the OS) — the assertions NEVER
 * depend on the real files of the repository (it changes over time).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { buildAsyncSummary } from '../peer/spawn-async-report.js';
import { buildBlockingSummary } from '../peer/delegation-blocking.js';
import {
  coordinatorClosingDirective, coordinatorLanguageLine, isVietnameseTask, noteCoordinatorLanguage,
  REPORT_LANGUAGE_HEADER,
} from '../peer/coordinator-language.js';
import { buildInitialSpecs } from '../peer/delegation-specs.js';
import { buildRoleGuidanceBlock } from '../peer/role-guidance.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../peer/findings-directive.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

let root = '';

/** The local copy of the findings text of ONE entry (the source of the citation). */
function writeLocal(name: string, body: string): string {
  const abs = path.join(root, name);
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
}

/** An index row of ONE worker. */
function row(over: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return {
    kbId: 653347, role: 'sa-agent', scope: 'sa-agent → backend/src/modules/pega/expression',
    round: 1, verifier: false, chars: 900, createdAt: '2026-12-04T00:00:00.000Z',
    declaredCount: 1, verified: true, ...over,
  };
}

/** The REAL body of `#653347` — the claim comes AFTER a secondary mention. */
const BODY_653347 = [
  'FINDINGS: 1',
  'Compare with backend/src/modules/pega/expression/ExprNodeValidator.ts:56-57 (the sibling check).',
  'FINDING: backend/src/modules/pega/expression/ExprNodeEvaluator.ts:41-43 — the modulo guard is missing',
  'backend/src/modules/pega/expression/ExprNodeEvaluator.ts:51-52 — the second branch has the same gap',
].join('\n');

describe('SA4E-445 Vòng 2.5 — the citation of the [VERIFIED FINDINGS] block', () => {
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-polish-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('MỤC 4-1: the citation of the CLAIM line wins over a secondary mention', () => {
    const entry = row({ localPath: writeLocal('f-653347.md', BODY_653347) });
    const block = buildVerifiedFindingsBlock([entry]) ?? '';
    expect(block).toContain('ExprNodeEvaluator.ts:41-43');
    expect(block).not.toContain('ExprNodeValidator.ts:56-57');
  });

  it('MỤC 4-2: a line with a host annotation is NEVER cited', () => {
    const body = [
      'FINDING: backend/src/modules/pega/expression/ExprOperators.ts [SYSTEM-CHECK: not read this session]:71 — guessed',
      'FINDING: backend/src/modules/pega/expression/ExprNodeEvaluator.ts:104 — read for real',
    ].join('\n');
    const entry = row({ localPath: writeLocal('f-annotated.md', body) });
    const block = buildVerifiedFindingsBlock([entry]) ?? '';
    expect(block).toContain('ExprNodeEvaluator.ts:104');
    expect(block).not.toContain('ExprOperators.ts');
  });

  it('MỤC 4-3: a body without any citation renders the id only', () => {
    const entry = row({ localPath: writeLocal('f-nocite.md', 'FINDINGS: 1 — no file cited here') });
    const block = buildVerifiedFindingsBlock([entry]) ?? '';
    expect(block).toContain('#653347');
    // The third field (the citation) is simply omitted — never invented.
    expect(block).not.toMatch(/\|\s*\S+\.\w+:\d+/);
  });
});

describe('SA4E-445 Vòng 2.5 — the REPORT LANGUAGE flag', () => {
  it('MỤC 4-4: a VIETNAMESE request ⇒ the language line says VIETNAMESE', () => {
    noteCoordinatorLanguage('tab-vi', '/sm-agent phối hợp team review đúng 4 scope');
    const line = coordinatorLanguageLine('tab-vi');
    expect(line).toContain(REPORT_LANGUAGE_HEADER);
    expect(line).toContain('VIETNAMESE');
  });

  it('MỤC 4-5: an ENGLISH request ⇒ NO language line (the language follows the request)', () => {
    noteCoordinatorLanguage('tab-en', 'review the whole repo and find bugs');
    expect(coordinatorLanguageLine('tab-en')).toBeUndefined();
    expect(isVietnameseTask('review the whole repo')).toBe(false);
    expect(isVietnameseTask('hãy review toàn bộ repo')).toBe(true);
  });

  it('MỤC 4-6: the language line reaches BOTH coordinator summaries', () => {
    noteCoordinatorLanguage('tab-vi', 'hãy review và tìm bug thật');
    const line = coordinatorLanguageLine('tab-vi');
    const blocking = buildRoundsSummary([], 'DIRECTIVE', [], line);
    expect(blocking).toContain(REPORT_LANGUAGE_HEADER);
    const async = buildAsyncSummary(1, 1, ['- a → b'], line);
    expect(async).toContain(REPORT_LANGUAGE_HEADER);
  });

  it('MỤC 4-7: no language line ⇒ the summaries stay unchanged', () => {
    noteCoordinatorLanguage('tab-en', 'review the whole repo');
    expect(buildRoundsSummary([], 'DIRECTIVE', [], coordinatorLanguageLine('tab-en'))).not.toContain(REPORT_LANGUAGE_HEADER);
    expect(buildAsyncSummary(1, 1, ['- a → b'], coordinatorLanguageLine('tab-en'))).not.toContain(REPORT_LANGUAGE_HEADER);
  });
});

describe('SA4E-445 vá 4 (mục 4a) — the CLOSING directive (the LAST line of the summary)', () => {
  it('MỤC 4-11: a VIETNAMESE request ⇒ the closing directive is VIETNAMESE', () => {
    noteCoordinatorLanguage('tab-vi2', 'hãy review và tìm bug thật');
    const line = coordinatorClosingDirective('tab-vi2');
    expect(line).toContain('BẮT BUỘC');
    expect(line).toContain('TIẾNG VIỆT');
    expect(line).toContain('STATUS: NO FINDINGS');
    expect(line).toContain('TUYỆT ĐỐI KHÔNG đưa vào mục GAPS');
    expect(line).toContain('GAP / UNVERIFIED / DEAD');
  });

  it('MỤC 4-12: a NON-Vietnamese request ⇒ the GAPS rule is still attached', () => {
    noteCoordinatorLanguage('tab-en2', 'review the whole repo');
    const line = coordinatorClosingDirective('tab-en2');
    expect(line).toContain('STATUS: NO FINDINGS');
    expect(line).toContain('GAPS');
    expect(line).toContain('GAP / UNVERIFIED / DEAD');
    expect(line).not.toContain('TIẾNG VIỆT');
  });

  it('MỤC 4-13: the blocking summary ENDS with the closing directive (after the verified table)', () => {
    noteCoordinatorLanguage('tab-vi3', 'hãy review và tìm bug thật');
    const summary = buildBlockingSummary('PLAN', [], [], '[HOST-VERIFIED STRUCTURED FINDINGS] table', 'tab-vi3');
    const lines = summary.split('\n').filter((l) => l.trim().length > 0);
    expect(lines[lines.length - 1]).toContain('TIẾNG VIỆT');
    expect(summary).toContain('[HOST-VERIFIED STRUCTURED FINDINGS] table\n\n⚠️ BẮT BUỘC');
  });

  it('MỤC 4-14: the async summary ENDS with the closing directive', () => {
    noteCoordinatorLanguage('tab-vi4', 'hãy review và tìm bug thật');
    const summary = buildAsyncSummary(1, 1, ['- a → b'], undefined, coordinatorClosingDirective('tab-vi4'));
    const lines = summary.split('\n').filter((l) => l.trim().length > 0);
    expect(lines[lines.length - 1]).toContain('TIẾNG VIỆT');
  });

  it('MỤC 4-15: the closing directive NEVER breaks the pinned directive budget', () => {
    // The directive itself stays ≤1.200 chars (the 16K leaf budget).
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('FINAL report');
  });
});

describe('SA4E-445 Vòng 2.5 — the QA runtime-check contract', () => {
  // SA4E-445 Vòng 2.5 (Lane 4, corrected): the contract lives in the qa-agent
  // ROLE LENS, NOT in a separate prompt block. A separate 449-char block broke
  // the PINNED 16K leaf budget (blueprint PHẦN 6 / Z1 — `systemPrompt + tools
  // + user#1` ≤ 8.400 chars, asserted by `sa4e-445-12factors-16k.test.ts`).
  it('MỤC 4-8: the qa-agent task carries the runtime-check rule', () => {
    const specs = buildInitialSpecs('review the scope', ['qa-agent'], ['e2e/src/screenplay/interactions']);
    const task = specs[0]?.task ?? '';
    // The GUARD-path check (the r2 miss: the first `actor.answer` ignores the
    // `deadline` ⇒ `WaitForText.ts:21`).
    expect(task).toMatch(/GUARD paths/);
    expect(task).toMatch(/timeout\/deadline/);
    // The PROVABILITY bar (the r2 false positive: `pxVal`).
    expect(task).toMatch(/the exact trigger/);
    expect(task).toMatch(/the observable wrong behaviour/);
    expect(task).toMatch(/report FINDINGS: 0/);
  });

  it('MỤC 4-9: the OTHER roles do NOT carry the QA runtime-check rule', () => {
    const specs = buildInitialSpecs('review the scope', ['dev-agent', 'sa-agent'], ['backend/src']);
    for (const spec of specs) {
      expect(spec.task).not.toMatch(/GUARD paths/);
      expect(spec.task).not.toMatch(/report FINDINGS: 0/);
    }
  });

  it('MỤC 4-10: the qa lens stays inside ONE prompt chunk (≤1.024 tokens)', () => {
    expect(buildRoleGuidanceBlock('qa-agent', { toolPolicyFollows: true }).length / 4).toBeLessThanOrEqual(1024);
  });
});
