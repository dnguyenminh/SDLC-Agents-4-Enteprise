/**
 * SA4E-445 MỤC 2b — a scope that IS ONE FILE.
 *
 * THE DEFECT (measured on the session `6b8fcb54`):
 *   `listScopeFiles()` walks a DIRECTORY. A scope that is a single FILE
 *   (`backend/src/modules/pega/expression/ExprOperators.ts`) or a line-range
 *   of it (`…#L1-500`) made `readdirSync(<file>)` throw ⇒ the pre-fetch
 *   returned `[]` ⇒ `realFilesInScope` was EMPTY ⇒ `scopeExhausted` was
 *   ALWAYS false ⇒ Round 2 retried the WHOLE file the worker had already
 *   read 100 % (5 files ⇒ ~15 minutes burnt for nothing).
 *
 * THE RULE: a scope that resolves to ONE existing file contributes exactly
 * ONE real file — its workspace-relative POSIX path (the shape the registry
 * stores in `filesCovered`, see `agent-run-files.ts` → `canonicalPath`).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { canonicalPath } from './worker-path-key.js';
import { parseBatchScope, stripBatchSuffix } from './delegation-scope-batch.js';

/** The `#L<start>-<end>` suffix of a line-range scope. */
const LINE_RANGE_SUFFIX = /#L\d+-\d+$/;

/** The base path of a scope (the line-range AND the batch suffix removed). */
export function scopeBasePath(scope: string): string {
  return stripBatchSuffix((scope ?? '').trim().replace(LINE_RANGE_SUFFIX, ''));
}

/** The stat of a path (undefined when it cannot be read). */
function statOf(abs: string): fs.Stats | undefined {
  try {
    return fs.statSync(abs);
  } catch {
    return undefined;
  }
}

/**
 * The workspace-relative POSIX path of a scope that IS one existing file.
 *
 * SA4E-445 Vòng 2.5: a BATCH scope of EXACTLY ONE file is that file; a batch
 * of several files is NOT a single file ⇒ undefined (the caller falls back to
 * the batch file list).
 *
 * @returns undefined when the scope is a folder, a missing path or empty
 *          (the caller then falls back to the directory listing).
 */
export function singleFileScopePath(workspaceRoot: string, scope: string): string | undefined {
  const batch = parseBatchScope(scope);
  if (batch) {
    if (batch.files.length !== 1) return undefined;
    const abs = path.resolve(workspaceRoot, batch.files[0]!);
    return statOf(abs)?.isFile() ? canonicalPath(path.relative(workspaceRoot, abs)) : undefined;
  }
  const base = scopeBasePath(scope);
  if (!base) return undefined;
  const abs = path.resolve(workspaceRoot, base);
  const stat = statOf(abs);
  if (!stat?.isFile()) return undefined;
  return canonicalPath(path.relative(workspaceRoot, abs));
}
