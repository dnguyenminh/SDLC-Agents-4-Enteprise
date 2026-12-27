/**
 * SA4E-481: Unit & Property-Based Tests for `git-ref-normalizer.ts`.
 * Covers STC PBT-01..03 and UT-01..04 (ADR-01, ADR-05, SEC-06).
 */
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeRepoKey,
  isDefaultBranch,
  isSentinelRef,
  MAX_REF_NAME_LENGTH,
  normalizeRefName,
  validateRefName,
} from '../shared/git-ref-normalizer.js';

const VALID_SEG = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9_-]{0,18}$/);
const VALID_BRANCH = fc.array(VALID_SEG, { minLength: 1, maxLength: 4 }).map((parts) => parts.join('/'));
const HOST_SEG = fc.stringMatching(/^[a-z0-9]{2,12}$/);
const REPO_SEG = fc.stringMatching(/^[A-Za-z0-9_-]{2,16}$/);

afterEach(() => {
  delete process.env.KB_DEFAULT_BRANCHES;
});

describe('SA4E-481 git-ref-normalizer UT', () => {
  // STC: UT-01 — Strips refs/heads/ once and preserves exact case
  it('UT-01: normalizes refs/heads/, preserves refs/tags/ and mixed case', () => {
    expect(normalizeRefName('refs/heads/SA4E-445')).toBe('SA4E-445');
    expect(normalizeRefName('refs/heads/feature/MyBranch')).toBe('feature/MyBranch');
    expect(normalizeRefName('refs/tags/v1.0')).toBe('refs/tags/v1.0');
    expect(normalizeRefName('SA4E-445')).toBe('SA4E-445');
    expect(normalizeRefName('refs/heads/refs/heads/nested')).toBe('refs/heads/nested');
    expect(normalizeRefName('')).toBeNull();
    expect(normalizeRefName(null)).toBeNull();
  });

  // STC: UT-02 — Rejects leading '-', invalid chars, empty, >255; accepts exact 255
  it('UT-02: validateRefName enforces syntax and length boundaries', () => {
    const invalid = ['', '  ', '-flag', 'feat bad', 'feat\nbad', 'feat/../main', 'a.lock', 'a@{0}', 'x'.repeat(256)];
    for (const raw of invalid) {
      expect(validateRefName(raw).ok).toBe(false);
    }
    expect(() => normalizeRefName('-leading-dash')).toThrow(/KB_INVALID_REF_NAME/);
    const exact255 = 'a'.repeat(MAX_REF_NAME_LENGTH);
    expect(validateRefName(exact255)).toEqual({ ok: true, refName: exact255 });
  });

  // STC: UT-03 — Sentinel ref detection
  it('UT-03: isSentinelRef identifies detached and workspace refs', () => {
    expect(isSentinelRef('detached')).toBe(true);
    expect(isSentinelRef('workspace')).toBe(true);
    expect(isSentinelRef('refs/heads/detached')).toBe(true);
    expect(isSentinelRef('refs/heads/WORKSPACE')).toBe(true);
    expect(isSentinelRef('SA4E-445')).toBe(false);
    expect(isSentinelRef(null)).toBe(false);
  });

  // STC: UT-05 (helper) — Configurable default branches
  it('isDefaultBranch honors KB_DEFAULT_BRANCHES env configuration', () => {
    expect(isDefaultBranch('main')).toBe(true);
    expect(isDefaultBranch('refs/heads/master')).toBe(true);
    expect(isDefaultBranch('release/1.x')).toBe(false);
    process.env.KB_DEFAULT_BRANCHES = 'main,release/1.x';
    expect(isDefaultBranch('release/1.x')).toBe(true);
    expect(isDefaultBranch('master')).toBe(false);
  });

  // STC: UT-04 — computeRepoKey URL normalization & local fallback
  it('UT-04: computeRepoKey matches SSH/HTTPS and scopes local fallback by projectId', () => {
    const ssh = computeRepoKey('sa4e', 'core', 'git@github.com:Org/Repo.git');
    const https = computeRepoKey('sa4e', 'core', 'https://GITHUB.COM/Org/Repo/');
    expect(ssh).toBe(https);
    expect(ssh).toMatch(/^url:[0-9a-f]{64}$/);
    const localA = computeRepoKey('sa4e', 'core', null);
    const localB = computeRepoKey('other', 'core', null);
    expect(localA).toMatch(/^local:[0-9a-f]{64}$/);
    expect(localA).not.toBe(localB);
  });
});

describe('SA4E-481 git-ref-normalizer PBT', () => {
  // STC: PBT-01 — Idempotency & case preservation
  it('PBT-01: normalizeRefName is idempotent and preserves case', () => {
    fc.assert(
      fc.property(VALID_BRANCH, (branch) => {
        const once = normalizeRefName(`refs/heads/${branch}`);
        expect(once).toBe(branch);
        expect(normalizeRefName(once)).toBe(once);
      }),
      { numRuns: 100 },
    );
  });

  // STC: PBT-02 — Rejects whitespace, control chars, '..', leading '-', >255
  it('PBT-02: validateRefName rejects invalid strings deterministically', () => {
    const badChar = fc.constantFrom(' ', '\t', '\n', '\x00', '..', '~', '^', ':', '?', '*', '[', '\\');
    const badRef = fc.tuple(VALID_SEG, badChar, VALID_SEG).map(([a, c, b]) => `${a}${c}${b}`);
    fc.assert(
      fc.property(badRef, (raw) => {
        expect(validateRefName(raw).ok).toBe(false);
      }),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(fc.string({ minLength: 256, maxLength: 280 }), (longRef) => {
        expect(validateRefName(longRef).ok).toBe(false);
      }),
      { numRuns: 50 },
    );
  });

  // STC: PBT-03 — Worktree-stable repo_key across SSH/HTTPS/trailing-slash/.git
  it('PBT-03: computeRepoKey is invariant across SSH/HTTPS remote variants', () => {
    fc.assert(
      fc.property(HOST_SEG, REPO_SEG, REPO_SEG, (host, org, repo) => {
        const domain = `${host}.com`;
        const k1 = computeRepoKey('p1', 'wt-a', `git@${domain}:${org}/${repo}.git`);
        const k2 = computeRepoKey('p2', 'wt-b', `https://${domain.toUpperCase()}/${org}/${repo}/`);
        expect(k1).toBe(k2);
        expect(k1.startsWith('url:')).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
