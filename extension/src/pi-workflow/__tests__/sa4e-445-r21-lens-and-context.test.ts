/**
 * SA4E-445 — the r21 REGRESSION PROOF (the live run `preuat-qwen16k-r21`).
 *
 * THE MEASURED DEFECTS of r21 (`documents/SA4E-445/scorecards/
 * e2e-preuat-qwen16k-r21.json`): G4 = 92% (up from 83% — the report-format
 * fix worked) but G2 = 0 / G3 = 0, because:
 *
 *   1. the qa worker of the BUG scope READ the golden file and concluded
 *      "Well-formed: has timeout deadline … No defect" — it never checked the
 *      ORDER of the deadline check (the first `actor.answer` at line 21 runs
 *      BEFORE the deadline guard) ⇒ the golden claim was never made;
 *   2. the qa worker of the CLEAN scope claimed 4 null-guard defects whose
 *      types are NON-nullable (`Promise<WebView>`) ⇒ the clean scope failed;
 *   3. the verifier that REFUTED a finding correctly (no file cited, only the
 *      symbol + the line) was stamped `[SYSTEM-CHECK UNVERIFIED — not found:
 *      PegValue.number, equals]` ⇒ the worker row was counted as DIRTY.
 *
 * The proofs below are REVERT-PROOF: undoing a fix fails the test.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatCheck, verifyFinding } from '../peer/finding-verify.js';
import { buildRoleGuidanceBlock } from '../peer/role-guidance.js';
import { scopeFilesOf } from '../peer/worker-scope-files.js';

describe('SA4E-445 r21 — the qa lens names the GUARD paths', () => {
  const lens = buildRoleGuidanceBlock('qa-agent', { toolPolicyFollows: true });

  it('states the guard defect in general terms (an await that can block past its deadline)', () => {
    expect(lens).toContain('an await that can block past its deadline');
  });

  it('keeps the GUARD-path vocabulary the round 2.5 contract pinned', () => {
    expect(lens).toContain('GUARD paths');
    expect(lens).toContain('timeout/deadline');
  });

  it('demands the DECLARED TYPE for a null-guard defect', () => {
    expect(lens).toContain('A null-guard defect needs the declared TYPE that admits null/undefined');
  });
});

describe('SA4E-445 r21 — the scope files are the grounding context', () => {
  it('parses the file list of a scope (with and without the verify suffix)', () => {
    const scope = 'dev-agent → backend/src/modules/pega/expression#files='
      + 'backend/src/modules/pega/expression/ExprNodeEvaluator.ts,backend/src/modules/pega/expression/ExprOperators.ts';
    expect(scopeFilesOf(scope)).toEqual([
      'backend/src/modules/pega/expression/ExprNodeEvaluator.ts',
      'backend/src/modules/pega/expression/ExprOperators.ts',
    ]);
    expect(scopeFilesOf(`${scope} (verify)`)).toHaveLength(2);
  });

  it('has NO file list for a scope without one', () => {
    expect(scopeFilesOf('qa-agent → e2e/src/screenplay/interactions')).toEqual([]);
    expect(scopeFilesOf(undefined)).toEqual([]);
  });
});

describe('SA4E-445 r21 — a CORRECT refutation is not a DIRTY worker', () => {
  /** The REAL r21 verifier report (no file cited — only the symbol + the line). */
  const REFUTED = [
    'The finding claims `1 == 1.0` yields false because text normalization of JS numbers differs.',
    'Constants are coerced via `PegValue.number(Number(node.value))` (line 67).',
    'The finding is **REFUTED**: `1 == 1.0` correctly evaluates to `true`.',
    '',
    'FINDINGS: 0',
  ].join('\n');

  const SCOPE = [
    'backend/src/modules/pega/expression/ExprNodeEvaluator.ts',
    'backend/src/modules/pega/expression/ExprOperators.ts',
  ];

  it('the refutation is VERIFIED when the scope files ground it', () => {
    const v = verifyFinding(REFUTED, path.resolve(__dirname, '../../../../'), SCOPE);
    expect(v.verified).toBe(true);
    expect(formatCheck(v)).toContain('VERIFIED');
  });

  it('WITHOUT the context the report stays unverified (the old behaviour)', () => {
    const v = verifyFinding(REFUTED, path.resolve(__dirname, '../../../../'));
    expect(v.verified).toBe(false);
  });

  it('the context is NOT a bypass — a FABRICATED file still fails', () => {
    const fabricated = 'FINDING: backend/src/modules/pega/expression/Nope.ts:3 — the claim.\n\nFINDINGS: 1';
    const v = verifyFinding(fabricated, path.resolve(__dirname, '../../../../'), SCOPE);
    expect(v.verified).toBe(false);
    expect(formatCheck(v)).toContain('Nope.ts');
  });

  it('an INVENTED symbol in a scope file still fails', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r21-'));
    try {
      fs.writeFileSync(path.join(root, 'subject.ts'), 'export const alpha = 1;\n');
      const v = verifyFinding('FINDING: subject.ts:1 — the guard throws `FakeCustomError`.',
        root, ['subject.ts']);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('not found: FakeCustomError');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
