/**
 * SA4E-454 hotfix — bullet/numbered finding isolation in report-sanitize.
 *
 * Regression fixture for the cross-contamination bug: when one bullet finding
 * fails the system-check, `downgradeBlock` was affecting ALL sibling bullets
 * in the same section (F-15..F-20 grouped into one block). This fix isolates
 * each bullet/numbered finding so only the failing one is downgraded.
 *
 * The fix uses LIST_ITEM_RE to detect bullet boundaries and scan forward
 * until the next bullet at the same indent level or a new verdict marker.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { sanitizeReport } from '../report-sanitize.js';

const REPO = path.resolve(__dirname, '../../../../..');

describe('SA4E-454 hotfix — bullet/numbered finding isolation', () => {
  it('Case 1 (repro 155e04ea): F-16 fake symbol downgrades ONLY F-16, F-15 + F-17 survive', () => {
    const report = [
      '### QA findings',
      '',
      '- **F-15** [CONFIRMED] Pool connection leak in database handler — `backend/src/server/routes/database.ts:1-5`',
      '- **F-16** [CONFIRMED] Missing validation in user service — function `nonExistentSymbolXyz` does not exist',
      '- **F-17** [CONFIRMED] Unhandled promise rejection in indexer — `extension/src/indexer-http.ts:110-120`',
    ].join('\n');

    const r = sanitizeReport(report, REPO);

    // F-16 should be downgraded
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('UNVERIFIED (system-check failed: nonExistentSymbolXyz)');

    // F-15 and F-17 should keep their CONFIRMED markers
    expect(r.text).toContain('**F-15** [CONFIRMED]');
    expect(r.text).toContain('**F-17** [CONFIRMED]');
  });

  it('Case 2 (numbered list): item 2 with fake symbol downgrades ONLY item 2, item 1 survives', () => {
    const report = [
      '### Findings summary',
      '',
      '1. [CONFIRMED] API key authentication uses constant-time comparison — `backend/src/server/middleware/api-key-auth.ts:10-15`',
      '2. [CONFIRMED] JWT secret rotation not implemented — function `nonExistentJwtRotation` is missing',
    ].join('\n');

    const r = sanitizeReport(report, REPO);

    // Item 2 should be downgraded
    expect(r.downgraded).toBe(1);
    expect(r.text).toContain('UNVERIFIED (system-check failed: nonExistentJwtRotation)');

    // Item 1 should keep its CONFIRMED marker
    expect(r.text).toContain('1. [CONFIRMED]');
  });

  it('Case 3 (sub-bullet with fake symbol): F-01 still downgraded (no SA4E-450 loosening), F-02 survives', () => {
    const report = [
      '### Security findings',
      '',
      '- **F-01** [CONFIRMED] SQL injection in user search — `backend/src/admin/routes/user.router.ts:10-20`',
      '  - Evidence: the query uses `nonExistentInjectionSymbol` without parameterization',
      '- **F-02** [CONFIRMED] API key auth uses constant-time comparison — `backend/src/server/middleware/api-key-auth.ts:1-10`',
    ].join('\n');

    const r = sanitizeReport(report, REPO);

    // F-01 should be downgraded (sub-bullet is inside its block)
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).toContain('UNVERIFIED (system-check failed:');

    // F-02 should survive
    expect(r.text).toContain('**F-02** [CONFIRMED]');
  });
});