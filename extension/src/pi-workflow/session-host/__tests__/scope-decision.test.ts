/**
 * SA4E-445 (live session 01a2aea7) — Windows path case-sensitivity and
 * duplicate separators in the shared scope decision.
 *
 * A worker brief with `documents//codebase-review/` must match the real
 * on-disk `documents/CODEBASE-REVIEW` on Windows, while genuine escapes
 * (`../secret`, sibling prefix `src-other` vs `src`) stay OUT_OF_SCOPE.
 */
import { describe, it, expect } from 'vitest';
import {
  withinScope, isScopeParent, outOfScopeReason,
} from '../scope-decision.js';

const WIN = process.platform === 'win32';

describe('withinScope — Windows case + duplicate separators', () => {
  it('matches a lowercased double-slash scope against real mixed-case on-disk path', () => {
    if (!WIN) return; // POSIX is case-sensitive by contract
    expect(withinScope('documents//codebase-review/', 'documents/CODEBASE-REVIEW/review.md')).toBe(true);
    expect(withinScope('documents/CODEBASE-REVIEW', 'documents//codebase-review/notes/a.md')).toBe(true);
  });

  it('collapses duplicate separators (exact equality and descendant)', () => {
    expect(withinScope('documents//foo/', 'documents/foo')).toBe(true);
    expect(withinScope('documents/foo', 'documents//foo//bar/baz.ts')).toBe(true);
    expect(withinScope('src\\pi-workflow', 'src\\\\pi-workflow\\\\peer\\\\a.ts')).toBe(true);
  });

  it('still REJECTS a parent traversal', () => {
    expect(withinScope('documents/foo', 'documents/foo/../secret.txt')).toBe(false);
    expect(withinScope('documents/foo', '../secret.txt')).toBe(false);
  });

  it('still REJECTS a sibling prefix (src-other is NOT inside src)', () => {
    expect(withinScope('src', 'src-other/secrets.txt')).toBe(false);
    expect(withinScope('documents/foo', 'documents/foo-other/a.ts')).toBe(false);
  });

  it('keeps case-sensitivity on non-Windows platforms', () => {
    if (WIN) return;
    expect(withinScope('documents/foo', 'documents/FOO/a.ts')).toBe(false);
    expect(withinScope('documents/foo', 'documents/foo/a.ts')).toBe(true);
  });
});

describe('isScopeParent — normalized single parent only', () => {
  it('allows the single parent with duplicate slashes', () => {
    expect(isScopeParent('documents//foo/', 'documents/')).toBe(true);
    if (WIN) expect(isScopeParent('documents//codebase-review/', 'DOCUMENTS')).toBe(true);
  });

  it('rejects non-parents and sibling prefixes', () => {
    expect(isScopeParent('src/pi-workflow', 'src')).toBe(true);
    expect(isScopeParent('src/pi-workflow', 'src-other')).toBe(false);
    expect(isScopeParent('src/pi-workflow', 'src/pi-workflow/peer')).toBe(false);
  });
});

describe('outOfScopeReason — normalized display + 3-part denial contract', () => {
  it('collapses duplicate slashes in the displayed scope and target', () => {
    const reason = outOfScopeReason('documents//codebase-review/', 'documents//other//secret.txt');
    expect(reason).toContain('OUT_OF_SCOPE');
    expect(reason).toContain('"documents/codebase-review/"');
    expect(reason).toContain('"documents/other/secret.txt"');
    expect(reason).toContain('ONLY');
  });

  it('keeps the parent traversal visible in the denial', () => {
    const reason = outOfScopeReason('src', '../secret');
    expect(reason).toContain('"../secret"');
    expect(reason).toContain('"src/"');
  });
});
