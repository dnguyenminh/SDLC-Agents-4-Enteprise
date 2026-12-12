/**
 * SA4E-445 JJ8 — file collection for scope pre-fetch.
 *
 * Extracted from worker-scope-prefetch.ts to keep each file ≤200 lines
 * and each function ≤20 lines.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Source files first — a worker reads .ts/.tsx/.js/.py before anything else. */
export const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py)$/i;

/** Test file pattern: *.test.* / *.spec.* */
export const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs|py)$/i;

/** Max directory depth scanned under the scope. */
export const MAX_DEPTH = 3;

/** Max files collected per sub-directory bucket. */
export const MAX_FILES_PER_SUBDIR = 20;

/** Collect the source files of one directory (bounded by depth + count). */
export function collectFiles(
  dir: string,
  depth: number,
  workspaceRoot: string,
  found: string[],
  skipDirs: Set<string>,
  excludeTestFiles: boolean,
): void {
  if (depth > MAX_DEPTH || found.length >= MAX_FILES_PER_SUBDIR) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (found.length >= MAX_FILES_PER_SUBDIR) return;
    if (e.name.startsWith('.') || skipDirs.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      collectFiles(full, depth + 1, workspaceRoot, found, skipDirs, excludeTestFiles);
      continue;
    }
    if (SOURCE_EXT.test(e.name) && (!excludeTestFiles || !TEST_FILE_RE.test(e.name))) {
      found.push(path.relative(workspaceRoot, full).replace(/\\/g, '/'));
    }
  }
}

/** The source files of one sub-directory (bounded by the global count). */
export function filesOfSubdir(
  abs: string,
  workspaceRoot: string,
  limit: number,
  skipDirs: Set<string>,
  excludeTestFiles: boolean,
): string[] {
  const out: string[] = [];
  collectFiles(abs, 1, workspaceRoot, out, skipDirs, excludeTestFiles);
  return out.slice(0, limit);
}

/** Collect ALL source files in a scope (for totalDiscovered count). No MAX_FILES limit. */
export function collectAllFiles(
  dir: string,
  workspaceRoot: string,
  skipDirs: Set<string>,
  excludeTestFiles: boolean,
): string[] {
  const out: string[] = [];
  function walk(currentDir: string, depth: number): void {
    if (depth > MAX_DEPTH) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(currentDir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || skipDirs.has(e.name)) continue;
      const full = path.join(currentDir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (SOURCE_EXT.test(e.name) && (!excludeTestFiles || !TEST_FILE_RE.test(e.name))) {
        out.push(path.relative(workspaceRoot, full).replace(/\\/g, '/'));
      }
    }
  }
  walk(dir, 0);
  return out;
}

/**
 * SA4E-445 AA6 — the files of one scope, ROUND-ROBIN over the sub-directories.
 *
 * LIVE EVIDENCE: the alphabetical walk returned 40 files of ONE sub-directory
 * (`backend/src/admin/...`) — the worker never saw `routes/`, `server/` or
 * `modules/`. The round-robin gives every top sub-directory a representative.
 *
 * Fix for JJ8: sort alphabetically INSIDE each child-directory bucket only,
 * remove the global localeCompare that destroyed the round-robin order.
 */
/** Filter and sort directory entries into subdirs and root source files. */
function splitEntries(
  entries: fs.Dirent[],
  skipDirs: Set<string>,
  excludeTestFiles: boolean,
): { subdirs: fs.Dirent[]; rootFiles: fs.Dirent[] } {
  const subdirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !skipDirs.has(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const rootFiles = entries
    .filter((e) => !e.isDirectory() && !e.name.startsWith('.') && SOURCE_EXT.test(e.name) && (!excludeTestFiles || !TEST_FILE_RE.test(e.name)))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { subdirs, rootFiles };
}

/** Collect one representative from each bucket per round (round-robin). */
function collectRoundRobin(
  rootFiles: fs.Dirent[],
  buckets: string[][],
  dir: string,
  workspaceRoot: string,
): string[] {
  const out: string[] = rootFiles.map((e) => path.relative(workspaceRoot, path.join(dir, e.name)).replace(/\\/g, '/'));
  for (let i = 0; out.length < MAX_FILES_PER_SUBDIR; i++) {
    let added = false;
    for (const bucket of buckets) {
      const file = bucket[i];
      if (!file || out.length >= MAX_FILES_PER_SUBDIR) continue;
      out.push(file);
      added = true;
    }
    if (!added) break;
  }
  return out.slice(0, MAX_FILES_PER_SUBDIR);
}

export function collectFilesRoundRobin(
  dir: string,
  workspaceRoot: string,
  skipDirs: Set<string>,
  excludeTestFiles: boolean,
): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const { subdirs, rootFiles } = splitEntries(entries, skipDirs, excludeTestFiles);
  const buckets = subdirs.map((d) => filesOfSubdir(path.join(dir, d.name), workspaceRoot, MAX_FILES_PER_SUBDIR, skipDirs, excludeTestFiles));
  return collectRoundRobin(rootFiles, buckets, dir, workspaceRoot);
}