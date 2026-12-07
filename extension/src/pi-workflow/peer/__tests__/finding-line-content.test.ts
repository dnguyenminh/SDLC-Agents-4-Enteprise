/**
 * SA4E-445 fix #5 — line-content verification (line drift).
 *
 * Regression fixtures are the REAL worker reports of the 2026-11-26 UAT:
 * every cited line range was WRONG (the code had moved), yet the system
 * check passed them because it only asked "does the file exist / is the line
 * inside the file?".
 *
 *   T4  `indexer-http.ts:104-105` → the code is at 110
 *   T4  `indexer-http.ts:102-109` → the code is at 112
 *   T4  `indexer-http.ts:111`     → the code is at 118-120
 *   T5  `withWorkbench.ts:41-43`  → the code is at 39
 *
 * The fail-safe side is equally important: a claim about a MISSING test must
 * NEVER be downgraded (the cited line is expected to lack the symbol), and a
 * correctly cited finding must stay verified.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { checkLineContent } from '../finding-line-content.js';
import { verifyFinding, formatCheck } from '../finding-verify.js';
import { sanitizeReport } from '../report-sanitize.js';

const REPO = path.resolve(__dirname, '../../../../..');

/** T4 finding 1 — `report.report` is at line 110, not 104-105. */
const T4_F1 = [
  '**1. `indexer-http.ts:104–105` (and 107) — unhandled report failures abort the whole indexing job**',
  '- **Symptom:** Calling "Index project code" throws and indexes **zero** files if the report channel fails.',
  '- **Root cause:** `report.report({ message: … })` is called with no try/catch. A single throw in the reporting path propagates up.',
].join('\n');

/** T4 finding 2 — `Promise.all` is at line 112, not 102-109. */
const T4_F2 = [
  '**2. `indexer-http.ts:102–109` — batch-wide error counting hides per-file read failures**',
  '- **Symptom:** If one file in a batch fails to read, `Promise.all` rejects on the first failure and the **entire batch** is counted as errored.',
  '- **Root cause:** Per-file reads are batched with `Promise.all` and there is no per-file isolation.',
].join('\n');

/** T4 finding 3 — the response handling is at 118-120, not 111. */
const T4_F3 = [
  '**3. `indexer-http.ts:111` — no inspection of the success response body**',
  '- **Symptom:** success is inferred solely from the promise resolving.',
  '- **Root cause:** `httpPostJson(url, …).then(() => true).catch(() => false)` uses the promise outcome only; the response body is never validated.',
].join('\n');

/** T5 finding 1 — the `as unknown as` cast is at line 39, not 41-43. */
const T5_F1 = [
  '**e2e/src/screenplay/interactions/withWorkbench.ts:41–43 — casting through `as unknown as` to reach a protected field**',
  '- Symptom: `return (ability as unknown as AbilityExposingSession).session.browser;`',
  '- Root cause: reads Serenity\'s protected `session` via a double `as` cast.',
].join('\n');

/** T1 finding 1 — a MISSING-test claim: the cited line must NOT contain the symbol. */
const T1_F1 = [
  '**1. `e2e/src/__tests__/env.test.ts:100` — missing negative case for invalid IDE value (spec STC step 1 not tested)**',
  '- Symptom: `P2` is the only positive case in the env suite; there is no test asserting that an *unknown* IDE throws `EnvConfigError`.',
  '- Root cause: the spec\'s negative requirement is unverified by any test.',
].join('\n');

/** T1 finding 2 — correctly cited (the `.toContain` assertion IS at line 120). */
const T1_F2 = [
  '**2. `e2e/src/__tests__/tasks.test.ts:84,108,120` — flow test asserts spy presence, not outcome**',
  '- Symptom: the `.toContain` checks (line 120) match the command-name strings verbatim.',
  '- Root cause: with a mocked browser, "invoked" and "succeeded" are indistinguishable.',
].join('\n');

/** The drift checks that failed for one fixture. */
function failed(text: string): ReturnType<typeof checkLineContent> {
  return checkLineContent(text, REPO).filter((c) => !c.found);
}

describe('SA4E-445 fix #5 — the cited line must contain the quoted evidence', () => {
  it('detects the T4 drift (report.report is at 110, not 104-105)', () => {
    const out = failed(T4_F1);
    expect(out).toHaveLength(1);
    expect(out[0]!.ref).toContain('indexer-http.ts');
    expect(out[0]!.reason).toContain('110');
  });

  it('detects the T4 drift (Promise.all is at 112, not 102-109)', () => {
    const out = failed(T4_F2);
    expect(out).toHaveLength(1);
    expect(out[0]!.reason).toContain('Promise.all');
    expect(out[0]!.reason).toContain('112');
  });

  it('detects the T4 drift (the response handling is at 118-120, not 111)', () => {
    const out = failed(T4_F3);
    expect(out).toHaveLength(1);
    expect(out[0]!.reason).toContain('118');
  });

  it('detects the T5 drift (the `as unknown as` cast is at 39, not 41-43)', () => {
    const out = failed(T5_F1);
    expect(out).toHaveLength(1);
    expect(out[0]!.reason).toContain('39');
  });

  it('never downgrades a MISSING-test claim (the cited line must lack the symbol)', () => {
    expect(failed(T1_F1)).toEqual([]);
  });

  it('never downgrades a correctly cited finding', () => {
    expect(failed(T1_F2)).toEqual([]);
  });

  it('ignores a finding without a line citation', () => {
    expect(checkLineContent('**3. `e2e/src/__tests__/env.test.ts` — no property coverage**', REPO)).toEqual([]);
  });

  it('Y6: flags a quoted span that is NOWHERE in the file (fabricated code, not inconclusive)', () => {
    // SA4E-445 Y6: the old "inconclusive when nowhere" rule let a worker
    // fabricate `toHaveProperty('browsers')` on a comment line. A quoted span
    // that exists NOWHERE in the cited file is now a failed citation.
    const text = '**1. `extension/src/indexer-http.ts:110` — `indexLibraryFiles` is called here.**';
    const out = failed(text);
    expect(out).toHaveLength(1);
    expect(out[0]!.reason).toContain('does not exist anywhere');
  });
});

describe('SA4E-445 fix #5 — the whole worker report', () => {
  it('flags every drifted finding of the REAL T4 report (3 of 3)', () => {
    const report = [T4_F1, '', T4_F2, '', T4_F3].join('\n');
    const out = failed(report);
    expect(out).toHaveLength(3);
    expect(out.map((c) => c.ref)).toEqual([
      'indexer-http.ts:104-105',
      'indexer-http.ts:102-109',
      'indexer-http.ts:111',
    ]);
  });

  it('flags NOTHING in the REAL T1 report (its citations are supported)', () => {
    const report = [T1_F1, '', T1_F2].join('\n');
    expect(failed(report)).toEqual([]);
  });
});

describe('SA4E-445 fix #5 — the drift reaches the recall marker and the sanitizer', () => {
  it('marks the drifted finding UNVERIFIED with the real line', () => {
    const v = verifyFinding(T4_F1, REPO);
    expect(v.verified).toBe(false);
    const check = v.checks.find((c) => c.kind === 'line');
    expect(check?.found).toBe(false);
    expect(formatCheck(v)).toContain('cited line does not match the claim');
  });

  it('downgrades a CONFIRMED block whose citation drifted', () => {
    const report = [
      '### CONFIRMED — #1: unhandled report failures abort the whole indexing job',
      '- Evidence: `extension/src/indexer-http.ts:104-105` — `report.report({ message: … })` is called with no try/catch.',
    ].join('\n');
    const r = sanitizeReport(report, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).toContain('UNVERIFIED (system-check failed:');
    expect(r.text).not.toContain('### CONFIRMED');
  });

  it('keeps a CONFIRMED block whose citation is correct', () => {
    const report = [
      '### CONFIRMED — #1: unhandled report failures abort the whole indexing job',
      '- Evidence: `extension/src/indexer-http.ts:110` — `report.report({ message: … })` is called with no try/catch.',
    ].join('\n');
    const r = sanitizeReport(report, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('### CONFIRMED');
  });
});
