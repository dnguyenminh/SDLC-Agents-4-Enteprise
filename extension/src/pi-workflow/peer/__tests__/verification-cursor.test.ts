/**
 * EBV — Verification cursor: system-driven transitions; empty ⇒ advance,
 * duplicate ⇒ nudge once then advance; never trips.
 */
import { describe, it, expect } from 'vitest';
import { emptyLedger, type FindingState, type LedgerFile } from '../evidence-ledger.js';
import {
  setFindings, activeFinding, onEmptySearch, onDuplicateQuery, allDone, nextDirective, MAX_NUDGE,
} from '../verification-cursor.js';

const f = (id: string, citations: string[]): FindingState => ({
  id, claim: id, citations, status: 'pending', boundEntryIds: [], missingRefs: [], nudgeCount: 0, updatedAt: '',
});

const withFindings = (findings: FindingState[]): LedgerFile => {
  const l = emptyLedger('s', '/ws');
  setFindings(l, findings);
  return l;
};

describe('verification-cursor', () => {
  it('activates the first open finding; citation-less is unverifiable at once', () => {
    const l = withFindings([f('F1', ['a.ts:1-2']), f('F2', [])]);
    expect(activeFinding(l)?.id).toBe('F1');
    expect(l.cursor.findings.find((x) => x.id === 'F2')?.status).toBe('unverifiable');
  });

  it('empty search marks the active finding unverifiable and advances', () => {
    const l = withFindings([f('F1', ['a.ts:1-2']), f('F2', ['b.ts:1-2'])]);
    onEmptySearch(l, 'grep', {});
    expect(l.cursor.findings.find((x) => x.id === 'F1')?.status).toBe('unverifiable');
    expect(activeFinding(l)?.id).toBe('F2');
  });

  it('duplicate query nudges once (MAX_NUDGE) then advances', () => {
    const l = withFindings([f('F1', ['a.ts:1-2']), f('F2', ['b.ts:1-2'])]);
    expect(MAX_NUDGE).toBe(1);
    expect(onDuplicateQuery(l, 'e1')).toBe('nudge');
    expect(l.cursor.findings.find((x) => x.id === 'F1')?.nudgeCount).toBe(1);
    expect(onDuplicateQuery(l, 'e1')).toBe('advance');
    expect(activeFinding(l)?.id).toBe('F2');
  });

  it('allDone + final directive when nothing is open', () => {
    const l = withFindings([f('F1', ['a.ts:1-2'])]);
    onEmptySearch(l, 'grep', {});
    expect(allDone(l)).toBe(true);
    expect(nextDirective(l)).toContain('FINAL report');
  });

  it('directive names the active finding and forbids inventing lines', () => {
    const l = withFindings([f('F1', ['a.ts:1-2'])]);
    expect(nextDirective(l)).toContain('F=F1');
    expect(nextDirective(l)).toContain('never invent');
  });
});