/**
 * SA4E-445 PHẦN 16 (`II3`/`II4`) — the STATUS of a review scope.
 *
 * WHY THIS EXISTS
 * UAT 2026-12-01 (coordinator `ae31f9bc`): the final report table described
 * 3 of 8 scopes WRONG — it called a verifier that had run a "dead verifier",
 * it called a scope with `FINDINGS: 1` a "0 defects" scope, and it listed a
 * finding the worker itself had already refuted. The coordinator had to
 * RE-READ the worker prose to build that table, and the prose is exactly the
 * part a 16K model paraphrases badly.
 *
 * The status is therefore computed from the MACHINE-READABLE facts of the
 * findings index (`worker-findings-index.json`), never from the prose.
 *
 * SA4E-445 PHẦN 18 (`JJ32`/`JJ33`/`R1`): the status is now a SIX-state
 * model — "the quote matched the file" (`QUOTE-MATCHED`) is NOT "the claim
 * was confirmed" (`VERIFIED`). The states themselves live in
 * `worker-findings-status-states.ts` (ONE rule, installed ONCE); this module
 * owns the scope FAMILY and delegates the decision to it.
 *
 * A scope is a FAMILY: the review, its retry/recreate and its verify share
 * one family key, so the status of a scope is the status of its whole chain.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { declaredOf, resolveScopeStatus, type ScopeStatus } from './worker-findings-status-states.js';

export type { ScopeStatus };
export { declaredOf };

/** The suffix the round policy appends to a retried / recreated / verified scope. */
const SCOPE_SUFFIX_RE = /\s*\((?:retry|recreate|verify)\)\s*$/;

/**
 * The scope FAMILY of a row — the key shared by the review, its retry and its
 * verify (`qa-agent → e2e/src/screenplay/tasks (retry) (verify)` and
 * `qa-agent → e2e/src/screenplay/tasks` are ONE scope).
 */
export function scopeFamily(scope: string): string {
  let current = scope ?? '';
  let previous = '';
  while (current !== previous) {
    previous = current;
    current = current.replace(SCOPE_SUFFIX_RE, '');
  }
  return current;
}

/** Every index row of one scope family (review + retries + verify). */
export function scopeFamilyRows(
  row: WorkerFindingIndexEntry,
  index: readonly WorkerFindingIndexEntry[],
): WorkerFindingIndexEntry[] {
  const family = scopeFamily(row.scope);
  return index.filter((e) => scopeFamily(e.scope) === family);
}

/**
 * The status of one scope row.
 *
 * SA4E-445 PHẦN 17 (P0-3): a FAILED verifier is NOT a verification.
 * SA4E-445 PHẦN 18 (`JJ33`): the verdict comes from the verifier's OWN
 * declared count — a clean verifier that declared 0 findings REFUTED the
 * claims of the earlier round (`REFUTED`), it did not verify them.
 *
 * @param row - The row of the worker run (review or verify)
 * @param index - EVERY row of the session (the family is resolved from it)
 */
export function scopeStatus(
  row: WorkerFindingIndexEntry,
  index: readonly WorkerFindingIndexEntry[],
): ScopeStatus {
  return resolveScopeStatus(row, scopeFamilyRows(row, index));
}

/**
 * The status resolver bound to the session index (the live one).
 *
 * SA4E-445 PHẦN 16 (`II3`): every renderer of an index row resolves the
 * status through THIS function, so the `STATUS:` label is always derived
 * from the machine-readable facts of the whole session — never from prose.
 *
 * @param sessionId - The coordinator tab (owns the findings index)
 * @param workspaceRoot - The workspace of the session
 */
export function sessionStatusResolver(
  sessionId: string,
  workspaceRoot: string,
): (row: WorkerFindingIndexEntry) => ScopeStatus {
  const index = readWorkerFindingsIndex(sessionId, workspaceRoot);
  return (row) => scopeStatus(row, index);
}
