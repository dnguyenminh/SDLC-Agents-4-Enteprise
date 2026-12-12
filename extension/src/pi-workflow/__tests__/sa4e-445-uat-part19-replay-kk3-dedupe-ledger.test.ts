/**
 * SA4E-445 Vòng 2 (P0) — REPLAY of the KK3-hotfix: the ledger paths are
 * DEDUPED before every comparison.
 *
 * LIVE EVIDENCE (tabs `61880b2a` + `4f47d261`): the evidence ledger holds ONE
 * entry per READ RANGE — a worker that read `exprEmit.ts` at TWO ranges
 * produced TWO entries with the SAME `file`. `uniqueSuffixMatch` demands
 * EXACTLY ONE suffix match ⇒ the duplicated path made an ALREADY READ file
 * look UNREAD ⇒ the host pinned a FALSE `GAP — cited files not in ledger:
 * exprEmit.ts` on it.
 *
 * THE KEY: case-insensitive on Windows (`f.toLowerCase()` — the file system
 * is), verbatim elsewhere; the first occurrence wins.
 *
 * THE ANTI-FORGERY RULE IS UNTOUCHED: two DIFFERENT files with the same
 * basename (`a/ExprOperators.ts` + `b/ExprOperators.ts`) stay two entries ⇒
 * the citation stays AMBIGUOUS ⇒ still `unread`.
 */
import { describe, it, expect } from 'vitest';
import { citedFilesNotInLedger } from '../peer/citation/report-citation-parse.js';

describe('SA4E-445 Vòng 2 — KK3-hotfix: the ledger paths are DEDUPED', () => {
  it('REPLAY exprEmit.ts: the SAME file read at 2 ranges is NOT unread', () => {
    const ledger = [
      { file: 'backend/src/modules/pega/expression/exprEmit.ts', found: true },
      { file: 'backend/src/modules/pega/expression/exprEmit.ts', found: true },
    ];
    const out = citedFilesNotInLedger(['exprEmit.ts:100'], ledger);
    expect(out.unread).toEqual([]);
    expect(out.normalized).toEqual(['exprEmit.ts']);
  });

  it('REPLAY windows: X.ts and x.ts are ONE ledger path (case-insensitive)', () => {
    const ledger = [
      { file: 'backend/src/X.ts', found: true },
      { file: 'backend/src/x.ts', found: true },
    ];
    expect(citedFilesNotInLedger(['backend/src/x.ts:10'], ledger).unread).toEqual([]);
    expect(citedFilesNotInLedger(['backend/src/X.ts:10'], ledger).unread).toEqual([]);
  });

  it('REGRESSION: two DIFFERENT files with the same basename stay ambiguous', () => {
    const ledger = [
      { file: 'a/ExprOperators.ts', found: true },
      { file: 'b/ExprOperators.ts', found: true },
    ];
    const out = citedFilesNotInLedger(['ExprOperators.ts:71'], ledger);
    expect(out.unread).toContain('ExprOperators.ts');
  });

  it('REGRESSION: a file that is NOT in the ledger stays unread', () => {
    const ledger = [{ file: 'backend/src/a.ts', found: true }];
    const out = citedFilesNotInLedger(['backend/src/ghost.ts:7'], ledger);
    expect(out.unread).toEqual(['backend/src/ghost.ts']);
    expect(out.normalized).toEqual(['backend/src/ghost.ts']);
  });

  it('REGRESSION: an entry with found:false never counts as a read', () => {
    const ledger = [
      { file: 'backend/src/a.ts', found: true },
      { file: 'backend/src/a.ts', found: false },
    ];
    expect(citedFilesNotInLedger(['backend/src/a.ts:7'], ledger).unread).toEqual([]);
  });
});
