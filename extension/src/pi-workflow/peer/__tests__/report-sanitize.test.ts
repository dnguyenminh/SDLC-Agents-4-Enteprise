/**
 * SA4E-445 — report sanitizer (hard system-check). A [CONFIRMED] tag whose
 * citation does not verify (file/line/symbol missing) is downgraded to
 * [UNVERIFIED] before the report reaches the coordinator.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { sanitizeReport } from '../report-sanitize.js';

const REPO = path.resolve(__dirname, '../../../../..');
const REAL = 'backend/src/server/routes/database.ts';

describe('sanitizeReport', () => {
  it('downgrades [CONFIRMED] with a non-existent file citation', () => {
    const r = sanitizeReport('[CONFIRMED] see backend/src/ghost.ts:10-20', REPO);
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('[UNVERIFIED');
    expect(r.text).not.toContain('[CONFIRMED]');
  });

  it('downgrades [CONFIRMED] citing a line beyond the file length', () => {
    const r = sanitizeReport(`[CONFIRMED] see ${REAL}:999999`, REPO);
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('[UNVERIFIED');
  });

  it('keeps [CONFIRMED] whose citation verifies', () => {
    const r = sanitizeReport(`[CONFIRMED] see ${REAL}:1-5`, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
  });

  it('is a no-op when there is no [CONFIRMED] tag', () => {
    const t = 'plain report with no tags';
    expect(sanitizeReport(t, REPO)).toEqual({ text: t, downgraded: 0 });
  });

  it('D5: downgrades the REAL UAT report (heading marker + evidence on the next line)', () => {
    // The exact fragment the coordinator shipped on 2026-11-26 — the fabricated
    // file `backend/src/agent/negotiation/negotiation-constants.ts` does not
    // exist (the real one is extension/src/pi-workflow/peer/…).
    const report = [
      '### CONFIRMED — #3: Negotiation retry cap = 4',
      '- Round-2 verdict: CONFIRMED',
      '- Evidence: backend/src/agent/negotiation/negotiation-constants.ts:8 → NEGOTIATION_MAX_ATTEMPTS = 4',
      '',
      '### CONFIRMED — #4: Negotiation busy window = 60s',
      '- Evidence: backend/src/agent/negotiation/negotiation-constants.ts:10 → NEGOTIATION_BUSY_LONG_MS = 60_000',
    ].join('\n');
    const r = sanitizeReport(report, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).not.toContain('### CONFIRMED');
    expect(r.text).not.toContain('verdict: CONFIRMED');
    expect(r.text).toContain('UNVERIFIED (system-check failed: backend/src/agent/negotiation/negotiation-constants.ts');
  });

  it('D5: keeps a report whose citations really exist', () => {
    const report = [
      '### CONFIRMED — #1: the real file',
      '- Evidence: backend/src/server/routes/database.ts:1-5',
    ].join('\n');
    const r = sanitizeReport(report, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('### CONFIRMED');
  });
});