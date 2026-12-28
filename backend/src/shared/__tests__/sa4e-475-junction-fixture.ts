/**
 * SA4E-475 F-1/F-2 — shared fixture for the symlink/junction escape suites.
 *
 * The whole fixture — INCLUDING the junction — lives under
 * `%LOCALAPPDATA%\Temp\opencode\`, NEVER inside the repository tree: the
 * junction sits inside a FAKE boundary, which is itself a temp directory.
 *
 * SAFETY (SA4E-475 §8 data-loss incident): the link is always removed with
 * `fs.rmdirSync` (link-only) BEFORE the recursive cleanup, so the cleanup can
 * never traverse the junction into its target.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Approved scratch area for every fixture of this suite. */
export const TEMP_BASE = path.join(os.tmpdir(), 'opencode');

/** Marker written ONLY into the out-of-boundary files (T10 assertion). */
export const OUTSIDE_MARKER = 'OUTSIDE_MARKER_1750000000000';

export interface JunctionFixture {
  /** The temp root that holds the fake boundary + the outside directory. */
  root: string;
  /** The FAKE file-access boundary (stands in for the repo root). */
  repo: string;
  /** A directory OUTSIDE the boundary — the junction target. */
  outside: string;
  /** A sibling of the boundary whose name shares the boundary's prefix. */
  sibling: string;
  /** The junction INSIDE the boundary that points at `outside`. */
  link: string;
  cleanup(): void;
}

/** Create a directory link — NTFS junction on win32 (no elevated rights), symlink elsewhere. */
export function createDirLink(target: string, linkPath: string): void {
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Remove ONLY the link, never its target (guards the SA4E-475 §8 data-loss incident). */
export function removeDirLink(linkPath: string): void {
  if (process.platform === 'win32') fs.rmdirSync(linkPath);
  else fs.unlinkSync(linkPath);
}

/** Write a file (creating parent dirs) under `base` and return its absolute path. */
export function writeFileAt(base: string, relPath: string, content: string): string {
  const full = path.join(base, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf-8');
  return full;
}

/** A fake boundary: <tmp>/repo (the file-access root) + <tmp>/outside + <tmp>/repo-evil. */
export function createJunctionFixture(relDoc: string): JunctionFixture {
  fs.mkdirSync(TEMP_BASE, { recursive: true });
  const root = fs.mkdtempSync(path.join(TEMP_BASE, 'sa4e475-junction-'));
  const repo = path.join(root, 'repo');
  const outside = path.join(root, 'outside');
  const sibling = path.join(root, 'repo-evil');
  const link = path.join(repo, 'link-out');
  fs.mkdirSync(path.join(repo, 'backend'), { recursive: true });
  writeFileAt(repo, relDoc, '# PLAN\n');
  writeFileAt(outside, 'secret.txt', `${OUTSIDE_MARKER} — this file lives OUTSIDE the boundary.\n`);
  writeFileAt(sibling, 'secret.txt', `${OUTSIDE_MARKER} — sibling prefix.\n`);
  createDirLink(outside, link);
  return {
    root, repo, outside, sibling, link,
    cleanup() { removeDirLink(link); fs.rmSync(root, { recursive: true, force: true }); },
  };
}
