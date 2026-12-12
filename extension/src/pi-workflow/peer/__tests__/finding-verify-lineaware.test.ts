/**
 * EBV — line-aware bound check in finding-verify: a cited `file:start-end` is
 * only real when the file has at least `end` lines (catches "line 200-265 of a
 * 36-line file" that the file-only check would wrongly pass).
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { verifyFinding } from '../finding-verify.js';

const REPO = path.resolve(__dirname, '../../../../..');
const DB = 'backend/src/server/routes/database.ts';

describe('finding-verify — line-aware bound check', () => {
  it('marks file:999999 UNVERIFIED when the file has fewer lines', () => {
    const v = verifyFinding(`see ${DB}:999999`, REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === `${DB}:999999`)?.found).toBe(false);
  });

  it('keeps a valid file:1-5 VERIFIED', () => {
    const v = verifyFinding(`see ${DB}:1-5`, REPO);
    expect(v.verified).toBe(true);
    expect(v.checks.find((c) => c.ref === `${DB}:5`)?.found).toBe(true);
  });

  it('does not add a line check when the file itself is missing', () => {
    const v = verifyFinding('see backend/src/server/ghost.ts:10-20', REPO);
    expect(v.checks.some((c) => c.ref.endsWith(':20'))).toBe(false);
  });
});