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
import * as path from 'node:path';

/** True when `target` is the scope dir or a descendant of it. */
export function withinScope(scopeDir: string, target: string): boolean {
  return target === scopeDir || target.startsWith(scopeDir + path.sep);
}

/** True when `target` is exactly the single parent directory of the scope. */
export function isScopeParent(scopeDir: string, target: string): boolean {
  return target === path.dirname(scopeDir);
}

/** The one-line OUT_OF_SCOPE reason shown to the model for `raw`. */
export function outOfScopeReason(assignedScope: string, raw: string): string {
  return `OUT_OF_SCOPE: Your assigned scope is "${assignedScope}/". "${raw}" is outside your scope — inspect files inside "${assignedScope}/" ONLY.`;
}