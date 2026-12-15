/**
 * SA4E-223 F-01 — Symlink path-traversal containment tests.
 * Verifies that files outside the workspace (and symlinks escaping it) are
 * rejected by the containment guard and by scanSingleFile.
 *
 * SA4E-475 F-2 — the escape cases now RUN on Windows: the link is an NTFS
 * JUNCTION (`fs.symlinkSync(target, link, 'junction')`), which needs no
 * elevated rights, and the fixture lives under the approved scratch area
 * `%LOCALAPPDATA%\Temp\opencode\` — NEVER inside the repository tree.
 * The link is removed with `fs.rmdirSync` (link-only) BEFORE the recursive
 * cleanup so the cleanup can never traverse it into its target.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  resolveContainedPath,
  isWithinWorkspace,
  resolveWorkspaceRoot,
} from '../path-safety.js';
import { scanSingleFile } from '../file-scanner.js';

let dir: string;
let outsideDir: string;
let outsideFile: string;
let link: string;
let insideFile: string;

beforeAll(() => {
  const base = path.join(os.tmpdir(), 'opencode');
  fs.mkdirSync(base, { recursive: true });
  dir = fs.mkdtempSync(path.join(base, 'ci-ps-'));
  insideFile = path.join(dir, 'a.ts');
  fs.writeFileSync(insideFile, 'export const x = 1;\n');
  outsideDir = fs.mkdtempSync(path.join(base, 'ci-ps-outside-'));
  outsideFile = path.join(outsideDir, 'secret.ts');
  fs.writeFileSync(outsideFile, 'TOP SECRET');
  link = path.join(dir, 'escape');
  fs.symlinkSync(outsideDir, link, process.platform === 'win32' ? 'junction' : 'dir');
});

afterAll(() => {
  try { fs.rmdirSync(link); } catch { /* ignore */ }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(outsideDir, { recursive: true, force: true });
});

describe('path-safety containment', () => {
  it('allows a real file inside the workspace', () => {
    const resolved = resolveContainedPath(insideFile, dir);
    expect(resolved).not.toBeNull();
    // Compare against the native form: plain realpathSync echoes the input's
    // 8.3 short form while the guard canonicalizes with realpathSync.native.
    expect(resolved).toBe(fs.realpathSync.native(insideFile));
  });

  it('rejects a file outside the workspace', () => {
    expect(resolveContainedPath(outsideFile, dir)).toBeNull();
  });

  it('isWithinWorkspace is true for contained path, false for escape', () => {
    const root = resolveWorkspaceRoot(dir);
    const inReal = fs.realpathSync.native(insideFile);
    expect(isWithinWorkspace(inReal, root)).toBe(true);
    expect(isWithinWorkspace(fs.realpathSync.native(outsideFile), root)).toBe(false);
  });

  it('rejects a symlink/junction that escapes the workspace', () => {
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(resolveContainedPath(path.join(link, 'secret.ts'), dir)).toBeNull();
    expect(resolveContainedPath(link, dir)).toBeNull();
  });
});

describe('scanSingleFile (F-01 integration)', () => {
  it('indexes a normal file inside the workspace', () => {
    const scanned = scanSingleFile(insideFile, dir);
    expect(scanned).not.toBeNull();
    expect(scanned!.relativePath).toBe('a.ts');
  });

  it('returns null for a path outside the workspace', () => {
    expect(scanSingleFile(outsideFile, dir)).toBeNull();
  });

  it('returns null for an escaping symlink/junction', () => {
    expect(scanSingleFile(path.join(link, 'secret.ts'), dir)).toBeNull();
  });
});
