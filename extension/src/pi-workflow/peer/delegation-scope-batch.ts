/**
 * SA4E-445 Vòng 2.5 — the BATCH SCOPE (an EXPLICIT list of files).
 *
 * THE MEASURED DEFECT (session r2, coordinator `6b5f26a7`): the planner split
 * a leaf folder into ONE scope per file and the round-robin then cut the list
 * at `maxScopes = 8`. The folder `backend/src/modules/pega/expression` has 15
 * root files (51.350 bytes); the cut is alphabetical, so only the FIRST three
 * of them ever reached a worker (`ExprFunctionName.ts`, `ExprNodeEvaluator.ts`,
 * `ExprNodeValidator.ts`) ⇒ `ExprOperators.ts` — the golden bug of the
 * `expression` scope (line 71, `applyModulo` throws `DIVISION_BY_ZERO`) — was
 * NEVER reviewed by anybody.
 *
 * THE FIX: a scope may carry an EXPLICIT file list — `<dir>#files=a.ts,b.ts` —
 * so several files travel together in ONE worker scope. The round-robin then
 * reaches DEEPER into every folder instead of spending one slot per file.
 *
 * The batch cap is DERIVED from the worker-window budget, hence every batch
 * provably fits one worker (`isScopeTooBig` is FALSE for all of them).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SAFE_RATIO, STATIC_OVERHEAD, TASK_OVERHEAD, WORKER_WINDOW } from './delegation-estimate-constants.js';

/** The `#files=<a,b,c>` suffix of a batch scope (the file list ends at whitespace). */
export const BATCH_SUFFIX_RE = /#files=([^\s#]+)/;

/** The max number of files in ONE batch scope. */
export const MAX_BATCH_FILES = 5;

/**
 * The max BYTES of ONE batch scope — derived from the worker window so that
 * `isScopeTooBig` is provably FALSE for every batch.
 */
export const MAX_BATCH_BYTES = Math.floor(
  ((WORKER_WINDOW * SAFE_RATIO) - STATIC_OVERHEAD - TASK_OVERHEAD) * 4 * 0.95,
);

/** A parsed batch scope: the base directory + the workspace-relative files. */
export interface BatchScope {
  baseDir: string;
  files: string[];
}

/** The size of a file in bytes (0 when it cannot be read). */
function sizeOf(abs: string): number {
  try { return fs.statSync(abs).size; } catch { return 0; }
}

/** The workspace-relative POSIX path of an absolute file. */
function relOf(workspaceRoot: string, abs: string): string {
  return path.relative(workspaceRoot, abs).replace(/\\/g, '/');
}

/** The base folder of a scope string (the arrow prefix and the markers removed). */
function baseDirOf(head: string): string {
  return head
    .replace(/^.*\u2192/, '')
    .replace(/(?:\s*\((?:verify|retry|round\s*\d+)\))+\s*$/gi, '')
    .trim();
}

/** Parse a scope into its batch parts (null when it is NOT a batch scope). */
export function parseBatchScope(scope: string): BatchScope | null {
  const m = BATCH_SUFFIX_RE.exec(scope ?? '');
  if (!m) return null;
  const files = (m[1] ?? '').split(',').map((f) => f.trim()).filter(Boolean);
  if (files.length === 0) return null;
  return { baseDir: baseDirOf((scope ?? '').slice(0, m.index)), files };
}

/** Render a batch scope. */
export function formatBatchScope(baseDir: string, files: readonly string[]): string {
  return `${baseDir}#files=${files.join(',')}`;
}

/** The scope WITHOUT the batch suffix. */
export function stripBatchSuffix(scope: string): string {
  return (scope ?? '').replace(BATCH_SUFFIX_RE, '').trim();
}

/** True when the scope carries an explicit file list. */
export function isBatchScope(scope: string): boolean {
  return parseBatchScope(scope) !== null;
}

/** The ABSOLUTE paths of the files of a batch scope (missing files skipped). */
export function batchScopeAbsFiles(workspaceRoot: string, scope: string): string[] | null {
  const batch = parseBatchScope(scope);
  if (!batch) return null;
  const out: string[] = [];
  for (const rel of batch.files) {
    const abs = path.resolve(workspaceRoot, rel);
    if (fs.existsSync(abs)) out.push(abs);
  }
  return out;
}

/** The workspace-relative files of a batch scope (missing files skipped). */
export function batchScopeFiles(workspaceRoot: string, scope: string): string[] | null {
  const abs = batchScopeAbsFiles(workspaceRoot, scope);
  if (!abs) return null;
  return abs.map((a) => relOf(workspaceRoot, a));
}

/** The total bytes of the files of a batch scope. */
export function batchScopeBytes(workspaceRoot: string, scope: string): number {
  const abs = batchScopeAbsFiles(workspaceRoot, scope) ?? [];
  return abs.reduce((sum, a) => sum + sizeOf(a), 0);
}

/**
 * Group files into batch scopes (deterministic).
 *
 * The biggest file comes first (the biggest file is the one a worker MUST
 * read); a file alone bigger than the cap gets a batch of its own — the caller
 * splits such a file by line ranges.
 */
export function groupFilesIntoBatches(
  workspaceRoot: string,
  baseDir: string,
  absFiles: readonly string[],
): string[] {
  const ordered = [...absFiles].sort((a, b) => (sizeOf(b) - sizeOf(a)) || a.localeCompare(b));
  const out: string[] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const abs of ordered) {
    const size = sizeOf(abs);
    if (current.length >= MAX_BATCH_FILES || (current.length > 0 && bytes + size > MAX_BATCH_BYTES)) {
      out.push(formatBatchScope(baseDir, current));
      current = [];
      bytes = 0;
    }
    current.push(relOf(workspaceRoot, abs));
    bytes += size;
  }
  if (current.length > 0) out.push(formatBatchScope(baseDir, current));
  return out;
}
