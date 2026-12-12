/**
 * SA4E-445 — the delegation plan (one narrow scope + role per worker).
 *
 * SA4E-445 vá 4 (mục 2 + 5d): the scope label of the task text is CLEAN.
 *
 * THE MEASURED DEFECT: the task text rendered the raw scope string and
 * appended a `/` to it — a batch scope became
 * `Review ONLY "backend/src/modules/pega/expression#files=…/ExprOperators.ts,…/"`
 * (the raw `#files=` list + a trailing `/` after `.ts`) and a single-file
 * scope became `Review ONLY "…/analyzer-declare.ts/"` (a path that does not
 * exist). The worker read the wrong paths and the OUT_OF_SCOPE guard keyed on
 * the malformed label.
 *
 * THE FIX: a batch scope lists its files in the base folder (the raw
 * `#files=` list never reaches the prompt), a file scope keeps its exact path
 * (no trailing `/`), and a folder scope keeps the trailing `/` (it means
 * "inside this folder").
 */
import * as path from 'node:path';
import { assignRolesToScopes } from './role-affinity.js';
import { parseBatchScope } from './delegation-scope-batch.js';
import type { RoleScopeAssignment } from './models/role-keywords.js';
import type { DelegationPlanItem } from './delegation-scopes-types.js';

/**
 * The scope part of the worker task (the clean form of the scope label).
 *
 * - a BATCH scope → the files of the batch, listed in the base folder;
 * - a FILE scope → the exact path (no trailing `/`);
 * - a FOLDER scope → the folder with the trailing `/` (it means "inside").
 */
export function scopeTaskText(scope: string): string {
  const batch = parseBatchScope(scope);
  if (batch) {
    const files = batch.files.map((f) => path.posix.basename(f)).join(', ');
    return `Review ONLY these ${batch.files.length} file(s) in "${batch.baseDir}": ${files}`;
  }
  const clean = scope.replace(/[\\/]+$/, '').trim();
  if (path.extname(clean)) return `Review ONLY "${clean}"`;
  return `Review ONLY "${clean}/"`;
}

/**
 * The scope LABEL of a prompt (the clean form — never the raw `#files=` list).
 *
 * SA4E-445 vá 4 (P1) — the DEAD-WIRED FIX: `scopeTaskText` cleaned the scope
 * of the PLAN, but the prompt that reaches the worker is built by
 * `buildWorkerTask` / `buildRetryTask` — they rendered the RAW scope string
 * (`"backend/src/…#files=backend/src/…/ExprOperators.ts,…"`), so the worker
 * still saw the technical batch syntax.
 *
 * The label shows the BASE DIR + the BASENAMES of the files — never the
 * `#files=` list, never a trailing `/` after a file name.
 */
export function formatScopeLabel(scope: string): string {
  const batch = parseBatchScope(scope);
  if (batch) {
    const files = batch.files.map((f) => path.posix.basename(f)).join(', ');
    return `"${batch.baseDir}" (${files})`;
  }
  const clean = scope.replace(/[\\/]+$/, '').trim();
  if (path.extname(clean)) return `"${clean}"`;
  return `"${clean}/"`;
}

/**
 * Build the delegation plan: pair each role with a narrow scope and a focused
 * task. This is the "plan first" step — the coordinator does NOT forward the
 * whole request; it hands each worker ONE narrow, reviewable sub-task.
 */
export function buildDelegationPlan(
  roles: readonly string[],
  scopes: readonly string[],
  task: string,
  assignments?: readonly RoleScopeAssignment[],
): DelegationPlanItem[] {
  // B2: one item per SCOPE, role chosen by affinity (plan == spawned workers).
  if (scopes.length === 0) {
    return roles.map((role) => ({ role, scope: '(whole task)', task }));
  }
  return (assignments ?? assignRolesToScopes(roles, scopes)).map(({ role, scope }) => ({
    role,
    scope,
    task: `${scopeTaskText(scope)} — find up to 3 real bugs (file:line — symptom — root cause). Use code_search + read_code_block. Do NOT explore outside this scope.`,
  }));
}
