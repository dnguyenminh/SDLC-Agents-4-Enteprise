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

/** True when `target` is the scope dir or a descendant of it. */
export function withinScope(scopeDir: string, target: string): boolean {
  return target === scopeDir || target.startsWith(scopeDir + path.sep);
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
  return target === path.dirname(scopeDir);
}

/** The one-line OUT_OF_SCOPE reason shown to the model for `raw`. */
export function outOfScopeReason(assignedScope: string, raw: string): string {
  return `OUT_OF_SCOPE: Your assigned scope is "${assignedScope}/". "${raw}" is outside your scope — inspect files inside "${assignedScope}/" ONLY.`;
}