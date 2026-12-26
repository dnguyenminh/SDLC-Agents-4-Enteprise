/**
 * Q6 — ONE scope decision shared by every tool.
 *
 * A path is in scope when it is the scope dir itself or a descendant of it.
 * `ls` may ALSO target the SINGLE parent of the scope (so a worker can orient
 * itself one level up), but never the workspace root or any higher ancestor.
 *
 * The old code let `ls` walk EVERY ancestor up to the workspace root while
 * `grep` / `read_code_block` on the same path were blocked, so a narrow scope
 * was not narrow. These helpers make `ls`, `grep`, `read_code_block` and
 * `code_search` reach the SAME conclusion for the SAME path.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { formatDenial } from './denial-message.js';

/**
 * SA4E-445 (live session 01a2aea7) — canonicalize a path for scope comparison.
 *
 * Windows is case-insensitive on disk, yet the scope string can come from a
 * worker brief (`documents//codebase-review/`) while real paths use a different
 * case (`documents/CODEBASE-REVIEW`). Collapse duplicate separators and compare
 * lowercased normalized paths on win32 so the SAME directory is never rejected
 * as OUT_OF_SCOPE — while POSIX keeps its case sensitivity.
 */
function canonicalScopePath(p: string): string {
  const normalized = path.normalize(p.replace(/[\\/]+/g, path.sep));
  // path.normalize KEEPS a trailing separator; strip it so the prefix check
  // matches the scope dir itself (e.g. "documents//foo/" vs "documents/foo").
  const trimmed = normalized.length > 1 && normalized.endsWith(path.sep)
    ? normalized.slice(0, -1) : normalized;
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

/** Collapse duplicate separators for display text (no path semantics change). */
function cleanDisplayPath(p: string): string {
  return p.replace(/[\\/]+/g, '/').replace(/\/+$/, '');
}

/** True when `target` is the scope dir or a descendant of it. */
export function withinScope(scopeDir: string, target: string): boolean {
  const scope = canonicalScopePath(scopeDir);
  const tgt = canonicalScopePath(target);
  const prefix = scope.endsWith(path.sep) ? scope : scope + path.sep;
  return tgt === scope || tgt.startsWith(prefix);
}

/**
 * SA4E-454 dot 8.4 — resolve a BARE FILENAME against the assigned scope.
 *
 * LIVE EVIDENCE (dogfood 2026-12-16): the verifier's `interactions` scope got
 * the bare name `WaitForText.ts` from the Doer's prose; `read_code_block
 * ("WaitForText.ts")` resolved to the workspace root and was blocked
 * OUT_OF_SCOPE (19s lost, the Golden Bug F-03 never got [CONFIRMED]).
 *
 * When `raw` carries NO separator and the file EXISTS directly inside the
 * scope dir, return the scope-relative path (`<scope>/<raw>`) so the tool
 * reads it instead of blocking. Anything else (traversal, missing file,
 * nested/absolute path) stays undefined ⇒ the caller keeps blocking — the
 * security boundary never widens.
 */
export function resolveBareScopePath(
  workspaceRoot: string, assignedScope: string, raw: string,
): string | undefined {
  if (!assignedScope || !raw || raw.includes('/') || raw.includes('\\')) return undefined;
  // `.` / `..` are DIRECTORY references, never bare filenames — the X6 rule
  // keeps blocking them (the Q6 replay test pins `grep "."` ⇒ OUT_OF_SCOPE).
  if (raw === '.' || raw === '..') return undefined;
  const scopeAbs = path.resolve(workspaceRoot, assignedScope);
  const candidate = path.resolve(workspaceRoot, assignedScope, raw);
  if (!withinScope(scopeAbs, candidate)) return undefined;
  try {
    if (!fs.existsSync(candidate)) return undefined;
  } catch {
    return undefined;
  }
  return `${assignedScope.replace(/[\\/]+$/, '')}/${raw}`;
}

/** True when `target` is exactly the single parent directory of the scope. */
export function isScopeParent(scopeDir: string, target: string): boolean {
  const scope = canonicalScopePath(scopeDir);
  return canonicalScopePath(target) === canonicalScopePath(path.dirname(scope));
}

/**
 * The OUT_OF_SCOPE reason shown to the model for `raw`.
 *
 * SA4E-445 Contract B: 3-part denial (what / why / next). The load-bearing
 * tokens stay: the `OUT_OF_SCOPE` rule id (the failure classifier + tests
 * scan for it), the scope with its trailing slash, the raw target, and the
 * `ONLY` boundary. Duplicate slashes are collapsed in the displayed paths.
 */
export function outOfScopeReason(assignedScope: string, raw: string): string {
  const scope = cleanDisplayPath(assignedScope);
  const target = cleanDisplayPath(raw);
  return formatDenial({
    what: `OUT_OF_SCOPE: "${target}" is outside your scope`,
    why: `your assigned scope is "${scope}/" — reading outside it burns context on files you must not cite`,
    nextStep: `inspect files inside "${scope}/" ONLY.`,
  });
}