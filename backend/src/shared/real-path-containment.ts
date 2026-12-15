/**
 * SA4E-475 F-1 — SINGLE shared choke point for REAL-PATH containment.
 *
 * ROOT CAUSE of the independent-QA finding F-1 (Major, AC-5 FAIL): the file
 * access boundary of the KB tools decided containment with LEXICAL checks
 * (`path.resolve` + prefix compare). A junction/symlink INSIDE the boundary
 * that points OUTSIDE was therefore invisible: the read followed the link and
 * the out-of-boundary content was written into the knowledge base (QA row
 * 658693). Three call sites shared the lexical primitive:
 *   - `shared/legacy-path-gate.ts`             (legacy RELATIVE branch — the leak)
 *   - `shared/multi-worktree-path-resolver.ts` (resolver legacy branch — site #2)
 *   - `modules/memory/dispatchers/helpers.ts`  (the READ path — site #3)
 *
 * This module owns the ONE authoritative real-path primitive used by all of
 * them. It is EXTRACTED from `engine/indexer/path-safety.ts` (SA4E-223 F-01 —
 * the same bug class, already fixed there for the indexer scanner) so the
 * shared pipeline reuses the proven implementation instead of duplicating it;
 * the indexer module keeps its public API by re-exporting these functions.
 *
 * Windows-safe rules (SA4E-475 F-1):
 *   - junction resolution  → `fs.realpathSync.native` (GetFinalPathNameByHandle;
 *     also expands 8.3 DOS short names, so root and candidate share one form)
 *   - case-insensitive     → the comparison key is lower-cased on win32
 *   - drive letter / UNC   → `\\?\` and `\\?\UNC\` prefixes fold to the DOS form
 *   - separator boundary   → a sibling prefix such as `<root>-evil` NEVER
 *     matches `<root>` (the child prefix always carries the path separator)
 *
 * The root may itself sit behind a junction ⇒ BOTH sides are compared in REAL
 * form, so a legitimate in-boundary file is never rejected because the
 * boundary itself is a link.
 */
import * as fs from 'fs';
import * as path from 'path';

/* ── SA4E-223 primitives (extracted from engine/indexer/path-safety.ts) ── */

/**
 * Canonicalize a single path. Returns null when the path cannot be resolved
 * (missing file / broken link).
 *
 * `realpathSync.native` always expands Windows 8.3 short names (NGUYEN~1 →
 * long); the JS `realpathSync` just echoes the input's form. Callers comparing
 * a per-file path against the root must use this so both sides share a form.
 */
export function canonicalRealPathSync(filePath: string): string | null {
  try {
    return fs.realpathSync.native(filePath);
  } catch {
    try {
      return fs.realpathSync(filePath);
    } catch {
      return null;
    }
  }
}

/** Resolve the canonical root, falling back to a string resolve. */
export function resolveWorkspaceRoot(workspace: string): string {
  try {
    return fs.realpathSync.native(workspace);
  } catch {
    try {
      return fs.realpathSync(workspace);
    } catch {
      return path.resolve(workspace);
    }
  }
}

/** Real path of the deepest EXISTING ancestor of `p`; null when nothing exists. */
export function nearestExistingRealPath(p: string): string | null {
  let cursor = path.resolve(p);
  for (;;) {
    if (fs.existsSync(cursor)) return canonicalRealPathSync(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

/* ── Windows-safe comparison ─────────────────────────────────────────────── */

/**
 * Strip the Windows DEVICE prefixes so a device path and its DOS form compare
 * equal: `\\?\C:\x` → `C:\x`, `\\?\UNC\server\share` → `\\server\share`.
 * A non-win32 path is returned unchanged.
 */
export function stripDevicePrefix(p: string): string {
  const s = p.replace(/\//g, '\\');
  if (/^\\\\\?\\UNC\\/i.test(s)) return '\\\\' + s.slice(8);
  if (/^\\\\\?\\/.test(s)) return s.slice(4);
  return s;
}

/** Canonical comparison key: absolute, normalised, case-folded on win32. */
export function containmentKey(target: string): string {
  const resolved = path.resolve(target);
  const folded = process.platform === 'win32' ? stripDevicePrefix(resolved).toLowerCase() : resolved;
  return trimTrailingSeparators(folded);
}

/**
 * THE lexical containment primitive — `candidate` is `root` itself or a
 * descendant of it. Separator-boundary aware (a sibling prefix such as
 * `<root>-evil` never matches) and case-folded on win32.
 *
 * Callers that need the AUTHORITATIVE verdict canonicalize both sides first
 * (`resolveContainedPath` / `symlinkEscape`) — this helper is the fast
 * pre-check and the shared implementation behind `containsFolded`.
 */
export function containsPath(root: string, candidate: string): boolean {
  const rootKey = containmentKey(root);
  const candidateKey = containmentKey(candidate);
  if (rootKey === candidateKey) return true;
  const prefix = rootKey.endsWith(path.sep) ? rootKey : rootKey + path.sep;
  return candidateKey.startsWith(prefix);
}

/**
 * T5/T9 — separator-boundary + win32 case-fold containment (extension parity).
 * Kept as the public name used by the shared consumers; delegates to the ONE
 * containment primitive (`containsPath`) — no duplicated logic.
 */
export function containsFolded(root: string, candidate: string): boolean {
  return containsPath(root, candidate);
}

/* ── The choke points ─────────────────────────────────────────────────────── */

/**
 * SA4E-223 F-01 primitive — resolve `filePath` to its canonical real path and
 * return it ONLY when it lies inside `workspace`. Returns null on escape OR
 * any fs error (broken link, missing file).
 */
export function resolveContainedPath(filePath: string, workspace: string): string | null {
  const realPath = canonicalRealPathSync(filePath);
  if (!realPath) return null;
  const root = resolveWorkspaceRoot(workspace);
  return containsPath(root, realPath) ? realPath : null;
}

/**
 * THE escape detector — real-path containment for every path branch.
 *
 * Returns the escaped REAL path when `resolvedPath` resolves outside `root`,
 * or null when it stays inside (or when the path cannot be resolved at all —
 * a missing file is reported by the caller, not by the containment gate).
 *
 * Both sides are compared in REAL form ⇒ a root that is itself behind a
 * junction does NOT produce a false positive (SA4E-475 F-1 / T9).
 */
export function symlinkEscape(root: string, resolvedPath: string): string | null {
  const real = nearestExistingRealPath(resolvedPath);
  if (real === null) return null;
  return containsPath(resolveWorkspaceRoot(root), real) ? null : real;
}

/**
 * True for a Windows DRIVE-RELATIVE path such as `C:foo` (NOT `C:\foo`).
 * Such a path is resolved against the per-drive current directory, NOT against
 * the requested root ⇒ it must never be accepted as a workspace-relative path.
 */
export function isDriveRelativePath(p: string): boolean {
  return /^[A-Za-z]:($|[^/\\])/.test(p);
}

/** Drop trailing separators, keeping the filesystem root intact. */
function trimTrailingSeparators(p: string): string {
  let end = p.length;
  while (end > 1 && (p[end - 1] === '\\' || p[end - 1] === '/')) end--;
  return p.slice(0, end);
}
