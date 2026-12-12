/**
 * SA4E-445 UAT-7e010c33 (U1) — the REAL unscanned directories of a delegation.
 *
 * LIVE EVIDENCE (session `7e010c33`): the coordinator's `## 3. Gaps` section
 * named ~20 things that exist NOWHERE (`PegaContentService`, `db/migrations/**`,
 * `zod-version-guard.ts`, …) — it had NO list of the dirs nobody scanned ⇒ it
 * INVENTED the names of the gaps.
 *
 * This module computes the gaps from the DISK: the code dirs of the scopes the
 * caller asked for (BEFORE the balanced split) that the FINAL scope list does
 * NOT cover. The scope rule lives in `delegation-scope-files.ts` (ONE source of
 * truth for estimate + split).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  countScopeCodeFiles, isSkippedScopeDir, listScopeCodeFiles, relScopePath,
} from './delegation-scope-files.js';
import { parseBatchScope } from './delegation-scope-batch.js';

/** The max depth of the candidate-directory walk (bounded). */
const MAX_WALK_DEPTH = 6;
/** The max number of candidate directories of one delegation (bounded). */
const MAX_CANDIDATES = 400;
/** The default cap of the returned list. */
const DEFAULT_MAX_DIRS = 12;
/** The max chars of the UNSCANNED DIRS line. */
const MAX_LINE_CHARS = 350;
/** The label of the UNSCANNED DIRS line (the marker of the fix). */
const UNSCANNED_DIRS_LABEL = '[UNSCANNED DIRS — REAL WORKSPACE ONLY]';
/** The tail of the UNSCANNED DIRS line (the rule the coordinator MUST follow). */
const UNSCANNED_DIRS_TAIL =
  ' (list ONLY dirs from this line as uncovered GAPs; NEVER invent service/file/migration names not listed here).';

/** A workspace-relative POSIX path (no `./`, no trailing `/`). */
function normalizeRel(rel: string): string {
  return rel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

/** True when `inner` lives INSIDE `outer` (`outer` is a parent directory). */
function isInside(inner: string, outer: string): boolean {
  return inner.startsWith(`${outer}/`);
}

/** True when the path is an existing directory. */
function isDirectory(abs: string): boolean {
  try { return fs.statSync(abs).isDirectory(); } catch { return false; }
}

/** The absolute path of a scope, INSIDE the workspace (never outside). */
function resolveInside(root: string, rel: string): string | undefined {
  const abs = path.resolve(root, rel);
  const back = path.relative(root, abs);
  if (!back || back.startsWith('..') || path.isAbsolute(back)) return undefined;
  return abs;
}

/** The child directories of one directory (the skipped ones are dropped). */
function childDirs(abs: string): string[] {
  try {
    return fs.readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !isSkippedScopeDir(e.name))
      .map((e) => path.join(abs, e.name));
  } catch { return []; }
}

/** Every directory under `abs` (bounded depth + bounded count). */
function walkDirs(abs: string, out: string[], depth: number): void {
  if (depth > MAX_WALK_DEPTH || out.length >= MAX_CANDIDATES) return;
  for (const dir of childDirs(abs)) {
    if (out.length >= MAX_CANDIDATES) return;
    out.push(dir);
    walkDirs(dir, out, depth + 1);
  }
}

/** Every directory of the raw scopes (deduped, workspace-relative POSIX). */
function candidateRels(workspaceRoot: string, rawScopes: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const scope of rawScopes) {
    const abs = resolveInside(workspaceRoot, normalizeRel(scope));
    if (!abs || !isDirectory(abs)) continue;
    const dirs = [abs];
    walkDirs(abs, dirs, 0);
    for (const dir of dirs) {
      const rel = relScopePath(workspaceRoot, dir);
      if (!rel || seen.has(rel)) continue;
      seen.add(rel);
      out.push(rel);
    }
  }
  return out;
}

/** True when the assigned scope covers the candidate directory. */
function coversCandidate(assigned: string, rel: string): boolean {
  const batch = parseBatchScope(assigned);
  if (batch) {
    // SA4E-445: a BATCH scope scanned only the FILES of its base dir ⇒ the
    // CHILD dirs of the base dir were NOT scanned ⇒ they stay REAL gaps.
    const dir = normalizeRel(batch.baseDir);
    return rel === dir || isInside(dir, rel);
  }
  return rel === assigned || isInside(rel, assigned) || isInside(assigned, rel);
}

/** True when an assigned scope covers the candidate directory. */
function isCovered(rel: string, assigned: readonly string[]): boolean {
  return assigned.some((a) => coversCandidate(a, rel));
}

/** The candidate directories that NO assigned scope covers. */
function uncoveredRels(rels: readonly string[], assigned: readonly string[]): string[] {
  const uncovered = rels.filter((rel) => !isCovered(rel, assigned));
  // A dir inside another uncovered dir is NOT a separate gap (the parent is).
  return uncovered.filter((rel) => !uncovered.some((o) => o !== rel && isInside(rel, o)));
}

/** The size metrics of one candidate dir (the REAL code files + the scope metric). */
function sizeOf(workspaceRoot: string, rel: string): { files: number; scope: number } {
  const abs = path.resolve(workspaceRoot, rel);
  return { files: listScopeCodeFiles(abs).length, scope: countScopeCodeFiles(abs) };
}

/**
 * The code dirs of the REQUESTED scopes the FINAL scope list does NOT cover.
 * @returns workspace-relative POSIX paths, biggest uncovered area first.
 */
export function computeUnscannedDirs(
  workspaceRoot: string,
  rawScopes: readonly string[],
  assignedScopes: readonly string[],
  maxDirs = DEFAULT_MAX_DIRS,
): string[] {
  if (!workspaceRoot || rawScopes.length === 0 || maxDirs <= 0) return [];
  const assigned = assignedScopes.map(normalizeRel).filter(Boolean);
  const uncovered = uncoveredRels(candidateRels(workspaceRoot, rawScopes), assigned);
  return uncovered
    .map((rel) => ({ rel, ...sizeOf(workspaceRoot, rel) }))
    .filter((c) => c.scope > 0 || c.files > 0)
    .sort((a, b) => b.files - a.files || b.scope - a.scope || a.rel.localeCompare(b.rel))
    .slice(0, maxDirs)
    .map((c) => c.rel);
}

/** The whole dirs that fit the line budget (never a half dir, never a cut name). */
function fitDirs(dirs: readonly string[], head: string, tail: string): string[] {
  const kept: string[] = [];
  for (const dir of dirs) {
    const body = [...kept, dir].join(', ');
    if (head.length + body.length + tail.length > MAX_LINE_CHARS) break;
    kept.push(dir);
  }
  while (kept.length > 0 && kept.length < dirs.length
    && head.length + `${kept.join(', ')}, …`.length + tail.length > MAX_LINE_CHARS) kept.pop();
  return kept;
}

/**
 * The ONE line that tells the coordinator which gaps are REAL (empty when
 * there is no gap — the 4-scope benchmark adds 0 chars).
 */
export function formatUnscannedDirsLine(dirs: readonly string[]): string {
  if (dirs.length === 0) return '';
  const head = `${UNSCANNED_DIRS_LABEL} `;
  const kept = fitDirs(dirs, head, UNSCANNED_DIRS_TAIL);
  if (kept.length === 0) return '';
  const more = kept.length < dirs.length;
  return `${head}${kept.join(', ')}${more ? ', …' : ''}${UNSCANNED_DIRS_TAIL}`;
}
