/**
 * SA4E-445 MỤC 2a — the ONE rule of "which files belong to a scope".
 *
 * THE DEFECT (measured on the session `6b8fcb54`):
 *   1. `CODE_EXT` matches `.ts` ⇒ EVERY `*.d.ts` (a TypeScript DECLARATION
 *      file) counted as a code file — the scope `generated/PegaExprLexer.d.ts`
 *      (12 lines, auto-generated) displaced the REAL source files;
 *   2. the `generated/` folder (auto-generated parsers/lexers) was scanned;
 *   3. the ESTIMATE (`listCodeFiles`) and the SPLIT (`countCodeFiles`) kept
 *      TWO copies of the rule ⇒ they drifted (different extension sets,
 *      different skip lists) ⇒ the "≤ 30 code files per scope" invariant of
 *      the 16K tier could not hold.
 *
 * THE RULE (one module, three consumers — estimate, split, small tier):
 *   1. a hidden folder (`.git`, `.pi`, …) and a build/generated folder
 *      (`node_modules`, `dist`, `out`, `build`, `coverage`, `generated`) are
 *      NEVER scanned;
 *   2. a `*.d.ts` / `*.d.cts` / `*.d.mts` file is NEVER a code file;
 *   3. every OTHER file matching `CODE_EXT` IS a code file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CODE_EXT, MAX_SCAN_FILES } from './delegation-estimate-constants.js';

/** The folders that are NEVER scanned for the files of a scope. */
export const SCOPE_SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules', '.git', 'dist', 'out', 'build', 'coverage', 'generated',
]);

/** The max depth of the bounded walk that counts the code files. */
export const MAX_COUNT_DEPTH = 4;

/** True when the folder is never scanned (hidden, build output, generated). */
export function isSkippedScopeDir(name: string): boolean {
  if (!name) return true;
  return name.startsWith('.') || SCOPE_SKIP_DIRS.has(name);
}

/** True when the file is a TypeScript DECLARATION file (`*.d.ts`). */
export function isDeclarationFile(name: string): boolean {
  return /\.d\.(c|m)?ts$/i.test(name);
}

/**
 * SA4E-454 dot 8.7.18 — vendored/minified bundles are NEVER scope code files.
 * A UI doer drew `chart.min.js` / `3d-force-graph.min.js` (one logical line)
 * and burned its budget for `FINDINGS: 0`. The rule lives HERE (the one place
 * "which files belong to a scope" is decided) so the plan, the estimate and
 * the split can never pick a minified file.
 */
export const VENDOR_FILE_RE = /\.(?:min|bundle)\.(?:js|mjs|cjs|css)$/i;

/** True when the file is a vendored/minified bundle (never reviewable). */
export function isVendorFile(name: string): boolean {
  return VENDOR_FILE_RE.test(name);
}

/** True when the file is a code file of a scope (NOT a declaration, NOT vendored). */
export function isScopeCodeFile(name: string): boolean {
  return CODE_EXT.test(name) && !isDeclarationFile(name) && !isVendorFile(name);
}

/** The entries of a folder (empty when it cannot be listed). */
function readDirEntries(abs: string): fs.Dirent[] {
  try {
    return fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Recursively list the code files under `abs` (bounded). */
export function listScopeCodeFiles(abs: string, acc: string[] = []): string[] {
  if (acc.length >= MAX_SCAN_FILES) return acc;
  for (const e of readDirEntries(abs)) {
    if (acc.length >= MAX_SCAN_FILES) break;
    if (e.isDirectory()) {
      if (isSkippedScopeDir(e.name)) continue;
      listScopeCodeFiles(path.join(abs, e.name), acc);
    } else if (isScopeCodeFile(e.name)) {
      acc.push(path.join(abs, e.name));
    }
  }
  return acc;
}

/** The code files DIRECTLY under `abs` (NOT recursive) — the ROOT files. */
export function rootScopeCodeFiles(abs: string): string[] {
  return readDirEntries(abs)
    .filter((e) => !e.isDirectory() && isScopeCodeFile(e.name))
    .map((e) => path.join(abs, e.name))
    .sort();
}

/** The number of code files under a folder (bounded walk). */
export function countScopeCodeFiles(abs: string, depth = 0): number {
  if (depth > MAX_COUNT_DEPTH) return 0;
  let count = 0;
  for (const e of readDirEntries(abs)) {
    if (isSkippedScopeDir(e.name)) continue;
    if (e.isDirectory()) count += countScopeCodeFiles(path.join(abs, e.name), depth + 1);
    else if (isScopeCodeFile(e.name)) count++;
  }
  return count;
}

/** The workspace-relative path of a file (forward slashes — the scope shape). */
export function relScopePath(workspaceRoot: string, absFile: string): string {
  return path.relative(workspaceRoot, absFile).replace(/\\/g, '/');
}
