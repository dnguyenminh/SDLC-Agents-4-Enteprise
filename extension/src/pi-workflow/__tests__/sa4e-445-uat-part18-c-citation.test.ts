/** SA4E-445 Part 18C - Q3: report cites files not in ledger ⇒ downgrade + system-check. */

import { describe, it, expect } from 'vitest';
import { reportFilesNotInLedger } from '../peer/report-block-downgrade.js';

describe('SA4E-445 Part 18C - Q3 Report Citation System-Check', () => {
  it('Q3: reportFilesNotInLedger downgrades blocks with unread citations (file:line format)', () => {
    // Use bare file:line citations (extractCitedFiles strips markdown prefixes like "Evidence:")
    const text = `### Finding #1
- Round-2 verdict: CONFIRMED
- backend/src/foo.ts:8
- Round-2 verdict: CONFIRMED
- nonexistent/path.ts:42`;

    const ledgerEntries = [
      { file: 'backend/src/foo.ts', found: true },
    ];

    const result = reportFilesNotInLedger(text, ledgerEntries, '/workspace');

    // Should have downgraded blocks
    expect(result.downgraded).toBeGreaterThan(0);
    // Should have unread files detected
    expect(result.unread).toContain('nonexistent/path.ts');
    // Sanitized text should contain system-check marker
    expect(result.sanitized).toContain('[SYSTEM-CHECK: not read this session]');
  });

  it('Q3: FINDINGS: 0 with no files read adds GAP marker', () => {
    const text = `FINDINGS: 0
- No findings confirmed
- No evidence available`;

    const ledgerEntries = [];

    const result = reportFilesNotInLedger(text, ledgerEntries, '/workspace');

    // Should have GAP marker
    expect(result.sanitized).toContain('[GAP — no files read this session]');
    // Should be downgraded
    expect(result.downgraded).toBeGreaterThan(0);
  });

  it('Q3: idempotent - already-noted lines skipped (using SYSTEM-CHECK UNVERIFIED format)', () => {
    // Use format that ALREADY_NOTED_RE matches: [SYSTEM-CHECK UNVERIFIED
    const text = `### Finding #1
- Round-2 verdict: CONFIRMED
- Evidence: backend/src/foo.ts:8 [SYSTEM-CHECK UNVERIFIED]
- Round-2 verdict: CONFIRMED
- Evidence: backend/src/foo.ts:8 [SYSTEM-CHECK UNVERIFIED]`;

    const ledgerEntries = [
      { file: 'backend/src/foo.ts', found: true },
    ];

    const result = reportFilesNotInLedger(text, ledgerEntries, '/workspace');

    // Should NOT double-note (already-noted RE should skip)
    expect(result.downgraded).toBe(0);
  });
});