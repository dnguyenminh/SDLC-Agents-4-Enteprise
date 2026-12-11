/**
 * SA4E-451 — the INVARIANTS of the fix (the measured rows that must NOT move)
 * and the ALIGNMENT of the main file (the appendix vs the scorecard c3).
 *
 * AC-451-2 — the fix must move EXACTLY ONE row of the real r16 index:
 *   - #656668 — the verifier CONFIRMED 0 of the 2 findings ⇒ the row stops
 *     being a mandatory verified finding (declaredCount 2 → 0);
 *   - #656642 + #656694 — the legitimate verified findings stay mandatory;
 *   - #656677 — the row whose citation check failed stays unchanged.
 *
 * AC-451-6 — the appendix and the scorecard c3 MUST answer "which file is this
 * finding about?" with the SAME main file: the FIRST source file MENTIONED in
 * the body (the c3 rule), then the scope, then the local path. The pre-fix
 * appendix used the first CITED file ⇒ the two disagreed on #656668
 * (`ExprOperators.ts` vs `PegaExpressionAst.ts`) ⇒ the appendix thought the
 * finding was already in the report while c3 charged I2 for dropping it.
 */
import { describe, expect, it } from 'vitest';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';
import { mainFileName } from '../session-host/coordinator-verified-appendix.js';
import { R16_BODY_656668, r16Rows } from './helpers/sa4e-451-r16-fixtures.js';
import { reingestR16Rows } from './helpers/sa4e-451-r16-replay.js';
import { c3MainFileOf, c3RowOf } from './helpers/sa4e-451-c3-equivalent.js';

describe('AC-451-2 — the invariant: the other measured rows are UNCHANGED', () => {
  it('AC-451-2: #656642 + #656694 stay verified + mandatory; #656677 is unchanged', () => {
    const rows = reingestR16Rows();
    const block = buildVerifiedFindingsBlock(rows) ?? '';
    expect(block).toContain('#656642');
    expect(block).toContain('#656694');
    expect(block).not.toContain('#656677');
    const [r642, , r677, r694] = rows;
    expect([r642!.verified, r642!.declaredCount]).toEqual([true, 1]);
    expect([r694!.verified, r694!.declaredCount]).toEqual([true, 2]);
    expect([r677!.verified, r677!.declaredCount]).toEqual([false, 4]);
  });

  it('AC-451-2: the MEASURED rows and the re-ingested rows differ ONLY on #656668', () => {
    const measured = r16Rows();
    const replayed = reingestR16Rows();
    const changed = measured.filter((m, i) => m.declaredCount !== replayed[i]!.declaredCount);
    expect(changed.map((c) => c.kbId)).toEqual([656668]);
  });
});

describe('AC-451-6 — the main file of a finding (the appendix and the c3 agree)', () => {
  it('AC-451-6: the appendix and the scorecard c3 answer the SAME for #656668', () => {
    const row656668 = reingestR16Rows().find((r) => r.kbId === 656668)!;
    const extension = mainFileName(row656668, R16_BODY_656668);
    const c3 = c3MainFileOf(c3RowOf(row656668, R16_BODY_656668));
    expect(extension).toBe('PegaExpressionAst.ts');
    expect(c3).toBe('PegaExpressionAst.ts');
    expect(extension).toBe(c3);
  });
});
