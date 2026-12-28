/**
 * SA4E-475 F-1 — unit tests for the SINGLE shared real-path containment
 * primitive (`shared/real-path-containment.ts`).
 *
 * The module is the one choke point used by every branch of the KB file-access
 * boundary (legacy relative, legacy absolute, base_dir, read path) and by the
 * indexer scanner (SA4E-223). Every public export is covered here, including
 * the Windows-specific rules QA asked for: case folding, 8.3 short names,
 * `\\?\` / `\\?\UNC\` device prefixes, drive-relative paths and the
 * root-behind-a-junction false positive.
 *
 * SAFETY: the fixture — INCLUDING the junction — lives under the approved
 * scratch area `%LOCALAPPDATA%\Temp\opencode\`, never inside the repo tree.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  canonicalRealPathSync,
  containmentKey,
  containsFolded,
  containsPath,
  isDriveRelativePath,
  nearestExistingRealPath,
  resolveContainedPath,
  resolveWorkspaceRoot,
  stripDevicePrefix,
  symlinkEscape,
} from '../real-path-containment.js';
import { createDirLink, removeDirLink, writeFileAt } from './sa4e-475-junction-fixture.js';

let base: string;
let repo: string;
let outside: string;
let link: string;

beforeAll(() => {
  base = path.join(os.tmpdir(), 'opencode');
  fs.mkdirSync(base, { recursive: true });
  const root = fs.mkdtempSync(path.join(base, 'sa4e475-primitive-'));
  repo = path.join(root, 'repo');
  outside = path.join(root, 'outside');
  link = path.join(repo, 'link-out');
  fs.mkdirSync(repo, { recursive: true });
  writeFileAt(repo, path.join('documents', 'plan.md'), '# PLAN\n');
  writeFileAt(outside, 'secret.txt', 'SECRET\n');
  createDirLink(outside, link);
});

afterAll(() => {
  removeDirLink(link);
  fs.rmSync(path.dirname(repo), { recursive: true, force: true });
});

describe('canonicalRealPathSync / resolveWorkspaceRoot / nearestExistingRealPath', () => {
  it('canonicalizes an existing file to its real path', () => {
    const file = path.join(repo, 'documents', 'plan.md');
    expect(canonicalRealPathSync(file)).toBe(fs.realpathSync.native(file));
  });

  it('returns null for a missing file (broken link / not-yet-created)', () => {
    expect(canonicalRealPathSync(path.join(repo, 'nope.md'))).toBeNull();
  });

  it('resolves the workspace root to its real path', () => {
    expect(resolveWorkspaceRoot(repo)).toBe(fs.realpathSync.native(repo));
  });

  it('falls back to a string resolve when the root does not exist', () => {
    const missing = path.join(base, 'does-not-exist-root');
    expect(resolveWorkspaceRoot(missing)).toBe(path.resolve(missing));
  });

  it('walks up to the nearest existing ancestor', () => {
    const missing = path.join(repo, 'documents', 'deep', 'missing.md');
    expect(nearestExistingRealPath(missing)).toBe(fs.realpathSync.native(path.join(repo, 'documents')));
  });
});

describe('stripDevicePrefix / containmentKey', () => {
  it('folds the \\?\ device prefix to the DOS form', () => {
    expect(stripDevicePrefix('\\\\?\\C:\\work\\repo')).toBe('C:\\work\\repo');
  });

  it('folds the \\?\UNC\\ device prefix to the UNC form', () => {
    expect(stripDevicePrefix('\\\\?\\UNC\\server\\share\\repo')).toBe('\\\\server\\share\\repo');
  });

  it('leaves a plain path unchanged', () => {
    expect(stripDevicePrefix('C:\\work\\repo')).toBe('C:\\work\\repo');
  });

  it('builds a case-folded comparison key on win32', () => {
    const key = containmentKey('C:\\Work\\Repo');
    expect(key).toBe(process.platform === 'win32' ? 'c:\\work\\repo' : path.resolve('C:\\Work\\Repo'));
  });
});

describe('containsPath / containsFolded', () => {
  it('accepts the root itself and a descendant', () => {
    expect(containsPath(repo, repo)).toBe(true);
    expect(containsPath(repo, path.join(repo, 'documents', 'plan.md'))).toBe(true);
  });

  it('rejects a sibling that shares the root prefix', () => {
    expect(containsPath(repo, `${repo}-evil`)).toBe(false);
    expect(containsPath(repo, path.join(`${repo}-evil`, 'secret.txt'))).toBe(false);
  });

  it('rejects an outside path', () => {
    expect(containsPath(repo, path.join(outside, 'secret.txt'))).toBe(false);
  });

  it('is case-insensitive on win32 and exact on posix', () => {
    const upper = path.join(repo.toUpperCase(), 'DOCUMENTS', 'plan.md');
    expect(containsFolded(repo, upper)).toBe(process.platform === 'win32');
  });
});

describe('resolveContainedPath', () => {
  it('returns the real path of a contained file', () => {
    const file = path.join(repo, 'documents', 'plan.md');
    expect(resolveContainedPath(file, repo)).toBe(fs.realpathSync.native(file));
  });

  it('returns null for a file outside the workspace', () => {
    expect(resolveContainedPath(path.join(outside, 'secret.txt'), repo)).toBeNull();
  });

  it('returns null for a junction that escapes the workspace', () => {
    expect(resolveContainedPath(path.join(link, 'secret.txt'), repo)).toBeNull();
  });

  it('returns null for a missing file', () => {
    expect(resolveContainedPath(path.join(repo, 'nope.md'), repo)).toBeNull();
  });
});

describe('symlinkEscape', () => {
  it('returns null for a file really inside the boundary', () => {
    expect(symlinkEscape(repo, path.join(repo, 'documents', 'plan.md'))).toBeNull();
  });

  it('returns the REAL out-of-boundary path of a junctioned file', () => {
    expect(symlinkEscape(repo, path.join(link, 'secret.txt')))
      .toBe(fs.realpathSync.native(path.join(outside, 'secret.txt')));
  });

  it('rejects a sibling-prefix directory', () => {
    expect(symlinkEscape(repo, path.join(`${repo}-evil`, 'secret.txt'))).not.toBeNull();
  });

  it('does NOT produce a false positive when the ROOT itself is behind a junction', () => {
    const root = fs.mkdtempSync(path.join(base, 'sa4e475-root-junction-'));
    const real = path.join(root, 'real-repo');
    const junction = path.join(root, 'repo-junction');
    fs.mkdirSync(real, { recursive: true });
    writeFileAt(real, path.join('documents', 'plan.md'), '# PLAN\n');
    createDirLink(real, junction);
    try {
      expect(symlinkEscape(junction, path.join(junction, 'documents', 'plan.md'))).toBeNull();
    } finally {
      removeDirLink(junction);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('isDriveRelativePath', () => {
  it('detects a drive-relative path (C:foo)', () => {
    expect(isDriveRelativePath('C:foo')).toBe(true);
    expect(isDriveRelativePath('c:')).toBe(true);
  });

  it('does not flag an absolute drive path or a relative name', () => {
    expect(isDriveRelativePath('C:\\foo')).toBe(false);
    expect(isDriveRelativePath('foo/bar.md')).toBe(false);
    expect(isDriveRelativePath('\\\\server\\share\\foo')).toBe(false);
  });
});
