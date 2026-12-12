/**
 * SA4E-445 — the repeated splitting of the too-big peer worker scopes.
 *
 * SA4E-445 Z4: on a 16K window a WIDE directory (> 30 code files) is split
 * into its top sub-modules (max 6) instead of being handed to ONE worker that
 * can only hold ~10 files. Without it a worker reads < 5% of the folder and
 * round 1 / round 2 disagree about what was covered (ROUND CONFLICT).
 *
 * SA4E-445 MỤC 2a: the file rule lives in `delegation-scope-files.ts` (ONE
 * source of truth for the ESTIMATE and the SPLIT — `generated/` and `*.d.ts`
 * are excluded from both) and the ROOT files of a folder are NEVER dropped
 * by the small-tier split.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isScopeTooBig, splitScope } from './delegation-estimate.js';
import {
  countScopeCodeFiles,
  isSkippedScopeDir,
  relScopePath,
  rootScopeCodeFiles,
} from './delegation-scope-files.js';
import { collectBalanced, groupScopeUnits } from './delegation-scope-units.js';

/** A directory with more code files than this is split on the 16K tier. */
export const SMALL_TIER_SCOPE_FILE_THRESHOLD = 30;

/** The max micro-scopes ONE wide directory may be split into (16K tier). */
export const MAX_SMALL_TIER_MICRO_SCOPES = 6;

/** The context window at/below which the sub-module split applies. */
const SMALL_TIER_NCTX = 16384;

/** The sub-directories of a scope with their code-file counts. */
function subdirsWithCount(abs: string): { name: string; count: number }[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return []; }
  return entries
    .filter((e) => e.isDirectory() && !isSkippedScopeDir(e.name))
    .map((e) => ({ name: e.name, count: countScopeCodeFiles(path.join(abs, e.name)) }))
    .filter((d) => d.count > 0);
}

/**
 * SA4E-445 BB4 — the sub-directories ordered PRODUCTION first.
 *
 * LIVE EVIDENCE (session `75098fd8`): `pega/__tests__` and `memory/__tests__`
 * took the first slots of the split, so the production code of `backend/src`
 * was never covered. The test directories now go LAST (unless every
 * sub-directory is a test directory).
 */
function orderSubdirs(subdirs: { name: string; count: number }[]): { name: string; count: number }[] {
  const isTestDir = (d: { name: string }) => /^(__tests__|tests?|__test__)$/i.test(d.name);
  const byCount = (a: { name: string; count: number }, b: { name: string; count: number }) => b.count - a.count;
  const tests = subdirs.filter(isTestDir).sort(byCount);
  const prod = subdirs.filter((d) => !isTestDir(d)).sort(byCount);
  if (prod.length === 0) return tests;
  return [...prod, ...tests];
}

/**
 * Split ONE wide scope into its top sub-modules (16K tier).
 *
 * SA4E-445 MỤC 2a — THE CAP RULE (deterministic):
 *   the micro-scopes are `[ROOT files…, sub-directories…]` and the list is
 *   cut at `MAX_SMALL_TIER_MICRO_SCOPES`. The ROOT files come FIRST — they
 *   are the REAL source files of the folder (the measured defect: the root
 *   files of `backend/src/modules/pega/expression/` were never reviewed).
 *   When the ROOT files alone exceed the cap, the FIRST files by name are
 *   kept — a deterministic cut, never a silent drop of the whole group.
 */
function splitSmallTierScope(workspaceRoot: string, scope: string): string[] {
  const abs = path.resolve(workspaceRoot, scope);
  const subdirs = subdirsWithCount(abs);
  if (subdirs.length < 2) return splitScope(workspaceRoot, scope).slice(0, MAX_SMALL_TIER_MICRO_SCOPES);
  const rootFiles = rootScopeCodeFiles(abs).map((f) => relScopePath(workspaceRoot, f));
  const subdirScopes = orderSubdirs(subdirs).map((d) => `${scope}/${d.name}`);
  return [...rootFiles, ...subdirScopes].slice(0, MAX_SMALL_TIER_MICRO_SCOPES);
}

/** Split ONE scope (the 16K tier splits wide directories into sub-modules). */
function splitOneScope(workspaceRoot: string, scope: string, smallTier: boolean): string[] {
  if (smallTier && countScopeCodeFiles(path.resolve(workspaceRoot, scope)) > SMALL_TIER_SCOPE_FILE_THRESHOLD) {
    return splitSmallTierScope(workspaceRoot, scope);
  }
  if (!isScopeTooBig(workspaceRoot, scope)) return [scope];
  return splitScope(workspaceRoot, scope);
}

/** One splitting pass over every scope. */
function splitPass(workspaceRoot: string, scopes: string[], smallTier: boolean): { scopes: string[]; changed: boolean } {
  const next: string[] = [];
  let changed = false;
  for (const scope of scopes) {
    const parts = splitOneScope(workspaceRoot, scope, smallTier);
    next.push(...parts);
    changed = changed || parts.length > 1 || parts[0] !== scope;
  }
  return { scopes: next, changed };
}

/**
 * Split too-big scopes REPEATEDLY (subdir → file → line ranges) until every
 * scope fits a worker window or cannot be split further.
 * @param nCtx - The worker context window (16K → wide dirs split into sub-modules)
 */
export function splitOversizedScopes(workspaceRoot: string, scopes: string[], nCtx?: number): string[] {
  const smallTier = nCtx !== undefined && nCtx <= SMALL_TIER_NCTX;
  let current = [...scopes];
  for (let pass = 0; pass < 3; pass++) {
    const result = splitPass(workspaceRoot, current, smallTier);
    current = result.scopes;
    if (!result.changed) break;
  }
  return current;
}

/**
 * SA4E-445 BB4 — expand every root INDEPENDENTLY and interleave them.
 *
 * LIVE EVIDENCE (session `75098fd8`): `backend/src` expanded into 12+
 * micro-scopes and `.slice(0, 8)` took 8/8 of them — `extension/src` and
 * `e2e/src` were cut out ENTIRELY (the coverage collapsed to
 * `backend/src/modules/pega/*` + `memory/*`).
 *
 * The round-robin guarantees that EVERY root contributes a representative
 * scope before any root takes a second slot.
 *
 * SA4E-445 Vòng 2.5 — the round-robin now spends a BATCH (several files of
 * the same folder) per slot instead of ONE file: with 4 roots and 8 slots
 * every root got 3 files ⇒ the golden files of the benchmark were never
 * assigned (measured on session r2 — `ExprOperators.ts` was dropped).
 */
export function splitScopesBalanced(
  workspaceRoot: string,
  rawScopes: readonly string[],
  maxScopes: number,
  nCtx?: number,
): string[] {
  if (rawScopes.length === 0 || maxScopes <= 0) return [];
  const units = rawScopes.map((root) => groupScopeUnits(
    workspaceRoot,
    splitOversizedScopes(workspaceRoot, [root], nCtx),
  ));
  return collectBalanced(units, maxScopes);
}
