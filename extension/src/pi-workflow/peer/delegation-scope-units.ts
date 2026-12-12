/**
 * SA4E-445 Vòng 2.5 — the allocation UNITS of a scope bucket.
 *
 * WHY A SEPARATE MODULE: `delegation-scopes-split.ts` was already at 153 lines
 * and the repo standard keeps every file inside 200.
 *
 * THE RULE: the round-robin of `splitScopesBalanced` spends ONE slot per file
 * of a folder ⇒ with 4 roots and 8 slots each root got 3 files ⇒ the golden
 * files of the benchmark were never assigned (measured on session r2).
 *
 * A UNIT is what one root contributes at ONE depth of the round-robin. The
 * consecutive PLAIN FILE scopes of the same folder form ONE unit (a batch
 * scope), so the round-robin reaches deeper into every folder.
 */
import * as path from 'node:path';
import { groupFilesIntoBatches } from './delegation-scope-batch.js';

/** One unit = the scopes one bucket contributes at ONE round-robin depth. */
export type ScopeUnit = string[];

/** A run of consecutive plain file scopes that share one parent folder. */
interface FileRun { dir: string; files: string[] }

/** True when the scope is a PLAIN file path (no line-range, no batch suffix). */
function isPlainFileScope(scope: string): boolean {
  if (scope.includes('#')) return false;
  return path.extname(scope) !== '';
}

/** The parent folder of a plain file scope ('' when it has none). */
function parentDirOf(scope: string): string {
  const idx = scope.lastIndexOf('/');
  return idx < 0 ? '' : scope.slice(0, idx);
}

/** Split a bucket into runs of same-folder file scopes + single other scopes. */
function splitIntoRuns(bucket: readonly string[]): Array<FileRun | string> {
  const out: Array<FileRun | string> = [];
  let run: FileRun | undefined;
  for (const scope of bucket) {
    if (!isPlainFileScope(scope)) { out.push(scope); run = undefined; continue; }
    const dir = parentDirOf(scope);
    if (!run || run.dir !== dir) { run = { dir, files: [] }; out.push(run); }
    run.files.push(scope);
  }
  return out;
}

/** The batch scopes of one file run (a single file stays a plain scope). */
function batchUnitsFor(workspaceRoot: string, run: FileRun): ScopeUnit[] {
  if (run.files.length === 1) return [run.files];
  const abs = run.files.map((f) => path.resolve(workspaceRoot, f));
  return groupFilesIntoBatches(workspaceRoot, run.dir, abs).map((s) => [s]);
}

/** The allocation units of one bucket. */
export function groupScopeUnits(workspaceRoot: string, bucket: readonly string[]): ScopeUnit[] {
  const units: ScopeUnit[] = [];
  for (const item of splitIntoRuns(bucket)) {
    if (typeof item === 'string') { units.push([item]); continue; }
    units.push(...batchUnitsFor(workspaceRoot, item));
  }
  return units;
}

/** Add the scopes of ONE depth to the output (false when nothing was added). */
function collectDepth(
  units: ScopeUnit[][], depth: number, out: string[], seen: Set<string>, maxScopes: number,
): boolean {
  let added = false;
  for (const bucket of units) {
    const unit = bucket[depth];
    if (!unit) continue;
    added = true;
    for (const scope of unit) {
      if (out.length >= maxScopes) return added;
      if (seen.has(scope)) continue;
      seen.add(scope);
      out.push(scope);
    }
  }
  return added;
}

/** The round-robin allocation over the buckets (one unit per root per depth). */
export function collectBalanced(units: ScopeUnit[][], maxScopes: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let depth = 0; out.length < maxScopes; depth++) {
    if (!collectDepth(units, depth, out, seen, maxScopes)) break;
  }
  return out;
}
