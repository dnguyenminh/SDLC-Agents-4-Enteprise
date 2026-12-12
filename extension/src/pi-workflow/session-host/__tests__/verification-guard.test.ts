/**
 * EBV — Verification guard: empty search advances (never trips); duplicate
 * (already-empty) query nudges once then advances.
 */
import { describe, it, expect } from 'vitest';
import { emptyLedger, recordToolResult } from '../../peer/evidence-ledger.js';
import { setFindings } from '../../peer/verification-cursor.js';
import { isDuplicateEmpty, handleEmptySearchEbv } from '../verification-guard.js';
import type { ToolLiveEvent } from '../../pi-event-mapper.js';

const WS = '/ws';
const ev = (name: string, args: Record<string, unknown>, result: string): ToolLiveEvent =>
  ({ phase: 'end', id: Math.random().toString(), name, args, result });

const withActive = () => {
  const l = emptyLedger('s', WS);
  setFindings(l, [{ id: 'F1', claim: 'x', citations: ['a.ts:1-2'], status: 'pending', boundEntryIds: [], missingRefs: [], nudgeCount: 0, updatedAt: '' }]);
  return l;
};

describe('verification-guard', () => {
  it('isDuplicateEmpty reflects prior empty entries only', () => {
    const l = emptyLedger('s', WS);
    const args = { pattern: 'foo', path: 'src' };
    expect(isDuplicateEmpty(l, 'grep', args)).toBe(false);
    recordToolResult(l, ev('grep', args, 'No matches found'), WS);
    expect(isDuplicateEmpty(l, 'grep', args)).toBe(true);
  });

  it('first empty search advances (active finding → unverifiable), returns true', () => {
    const l = withActive();
    expect(handleEmptySearchEbv(l, 'grep', { pattern: 'foo' })).toBe(true);
    expect(l.cursor.findings[0]!.status).toBe('unverifiable');
  });

  it('duplicate empty search nudges (does not trip)', () => {
    const l = withActive();
    const args = { pattern: 'foo', path: 'src' };
    recordToolResult(l, ev('grep', args, 'No matches found'), WS); // prior empty
    handleEmptySearchEbv(l, 'grep', args); // duplicate → nudge
    expect(l.cursor.findings[0]!.nudgeCount).toBe(1);
    expect(l.cursor.findings[0]!.status).toBe('pending'); // still open, not tripped
  });
});