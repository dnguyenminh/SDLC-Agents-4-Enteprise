/**
 * SA4E-445 Vòng 2.5 — the FILE LIST of one scope (extracted for the size gate).
 *
 * `worker-scope-prefetch.ts` was at 195 lines; the BATCH branch of
 * `listScopeFiles` pushed its implementation over the 20-line function budget.
 * The listing lives here now — the public import path is UNCHANGED
 * (`worker-scope-prefetch.js` re-exports `listScopeFiles`).
 */
import * as path from 'node:path';
import {
  collectAllFiles,
  collectFilesRoundRobin,
  SOURCE_EXT,
  TEST_FILE_RE,
} from './worker-scope-prefetch-files.js';
import { batchScopeFiles } from './delegation-scope-batch.js';
import { VENDOR_FILE_RE } from './delegation-scope-files.js';

/** Options of one scope listing. */
export interface ScopePrefetchOptions {
  /** Skip `__tests__` directories and `*.test.*` / `*.spec.*` files. Default: true for non-QA roles. */
  excludeTests?: boolean;
}

/** Directories never scanned by the listing (base set, tests excluded by option). */
export const BASE_SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.pi', '.code-intel']);

/** The name of the test directory. */
export const TEST_DIR_NAME = '__tests__';

/**
 * SA4E-454 dot 8.7.13 — vendored/minified bundles are NEVER reviewable: a UI
 * worker that drew `3d-force-graph.min.js` (one logical line, 1.3 MB) read it,
 * compacted once and filed INCOMPLETE SYNTHESIS — there was nothing to review.
 * Minified/`bundle` builds are excluded from every scope listing.
 *
 * SA4E-454 dot 8.7.18: the ONE source of the rule moved to `delegation-scope-files`
 * (the module that decides "which files belong to a scope") so the scope
 * SELECTION (plan/estimate/split) also drops minified files — re-exported here
 * so the existing import path keeps working.
 */
export { VENDOR_FILE_RE };

/** Build the skip-dirs set for a given role. */
export function buildSkipDirs(excludeTests: boolean): Set<string> {
  const set = new Set(BASE_SKIP_DIRS);
  if (excludeTests) set.add(TEST_DIR_NAME);
  return set;
}

/** The files of a BATCH scope (null when the scope carries no explicit file list). */
function batchFilesOf(workspaceRoot: string, scope: string, excludeTests: boolean): string[] | null {
  const batch = batchScopeFiles(workspaceRoot, scope);
  if (!batch) return null;
  return batch.filter((f) => {
    const base = path.basename(f);
    if (excludeTests && TEST_FILE_RE.test(base)) return false;
    return !VENDOR_FILE_RE.test(base);
  });
}

/** The source files of one DIRECTORY scope (round-robin, source files first). */
function dirFilesOf(
  workspaceRoot: string, scope: string, excludeTests: boolean,
): { files: string[]; totalDiscovered: number } {
  const skipDirs = buildSkipDirs(excludeTests);
  const scopeDir = path.resolve(workspaceRoot, scope);
  const allFiles = collectAllFiles(scopeDir, workspaceRoot, skipDirs, excludeTests);
  const found = collectFilesRoundRobin(scopeDir, workspaceRoot, skipDirs, excludeTests)
    .filter((f) => !VENDOR_FILE_RE.test(path.basename(f)));
  const tsFiles = found.filter((f) => SOURCE_EXT.test(f));
  const otherFiles = found.filter((f) => !SOURCE_EXT.test(f));
  return { files: [...tsFiles, ...otherFiles], totalDiscovered: allFiles.length };
}

/** The REAL source files of one scope (workspace-relative, source files first). */
// Overload 1: options is an object → returns object with files + totalDiscovered
export function listScopeFiles(
  workspaceRoot: string,
  scope: string,
  options: ScopePrefetchOptions,
): { files: string[]; totalDiscovered: number };
// Overload 2: options is boolean or undefined → returns string[] (backward compat)
export function listScopeFiles(
  workspaceRoot: string,
  scope: string,
  options?: boolean,
): string[];
// Implementation
export function listScopeFiles(
  workspaceRoot: string,
  scope: string,
  options?: ScopePrefetchOptions | boolean,
): string[] | { files: string[]; totalDiscovered: number } {
  const excludeTests = typeof options === 'boolean' ? options : (options?.excludeTests ?? false);
  // SA4E-445 Vòng 2.5: a BATCH scope carries an explicit file list ⇒ the
  // pre-fetch hands the worker EXACTLY those files (never the whole folder).
  const batch = batchFilesOf(workspaceRoot, scope, excludeTests);
  if (batch) {
    if (typeof options === 'object' && options !== null) return { files: batch, totalDiscovered: batch.length };
    return batch;
  }
  const dir = dirFilesOf(workspaceRoot, scope, excludeTests);
  if (typeof options === 'object' && options !== null) return dir;
  return dir.files;
}
