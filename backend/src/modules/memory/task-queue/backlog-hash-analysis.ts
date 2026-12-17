/**
 * The R7 analysis — the scope snapshot + the hashable-row selection.
 *
 * TDD §7.4.1 / §7.4.2. The analysis is READ-ONLY: it reads the live rows ONCE
 * and groups them by the CANONICAL key.
 *
 * The report carries TWO views of the same data set:
 *   - the SCOPE view (the project + the task types) — the mutation scope;
 *   - the GLOBAL view (every project, every task type) — the CONTEXT, so the
 *     residual outside the scope is EXPLAINED and never contradicts the scope
 *     number (D28 / F‑m3).
 *
 * The hashable-row selection implements the safety rule of the backfill: a row
 * is hashed ONLY when its canonical group holds exactly ONE live row after the
 * resolution of the pass. A group that still holds several live rows is NOT
 * hashed — writing the hash of two rows of the same group is exactly what
 * raises the REAL `23505` (TDD §7.4.1 — "the backfill cannot run first").
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { resolveTaskTypes } from './backlog-measure.js';
import {
  canonicalHashOf, groupByCanonicalHash, findDuplicateGroups, findHardStopGroups, pickSurvivor,
} from './backlog-hash-groups.js';
import {
  countDuplicateEntryGroups, countMultiRowEntryGroups, findSelfResolvingPairs,
} from './backlog-hash-entry-groups.js';
import { selectLiveRows, type HashScope, type HashWrite } from './backlog-hash-rows.js';
import type {
  BacklogHashOptions, CanonicalGroup, HardStopGroup, LiveHashRow, SelfResolvingPair,
} from './backlog-hash-types.js';

/** The default bound of one pass — the number of duplicate GROUPS resolved. */
export const R7_DEFAULT_LIMIT = 10;

/** The analysis of one view of the live rows. */
export interface ScopeAnalysis {
  scope: HashScope;
  rows: LiveHashRow[];
  groups: CanonicalGroup[];
  duplicates: CanonicalGroup[];
  hardStops: HardStopGroup[];
  selfResolvingPairs: SelfResolvingPair[];
  multiRowEntryGroups: number;
  duplicateEntryGroups: number;
  unhashableRows: number;
}

/** The rows whose `content_hash` can be written safely. */
export interface HashableRows {
  /** The number of rows that can be hashed. */
  hashable: number;
  /** The writes — the id + the canonical hash. */
  writes: HashWrite[];
}

/** The bound of one pass — the number of duplicate groups resolved. */
export function resolveLimit(limit: number | undefined): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit)
    ? Math.trunc(limit) : R7_DEFAULT_LIMIT;
  return Math.max(1, raw);
}

/** The scope of a run — the project + the task types (C‑7). */
export function resolveHashScope(options: BacklogHashOptions): HashScope {
  return {
    projectScope: options.projectScope,
    taskTypes: resolveTaskTypes(options.taskTypes),
  };
}

/** The rows of the scope — the project + the task types. */
export function filterScopeRows(rows: LiveHashRow[], scope: HashScope): LiveHashRow[] {
  return rows.filter(
    (row) => row.project_id === scope.projectScope && scope.taskTypes.includes(row.task_type),
  );
}

/** Group the rows of one view — PURE. */
export function analyzeRows(rows: LiveHashRow[], scope: HashScope): ScopeAnalysis {
  const groups = groupByCanonicalHash(rows);
  const duplicates = findDuplicateGroups(groups);
  return {
    scope,
    rows,
    groups,
    duplicates,
    hardStops: findHardStopGroups(groups),
    selfResolvingPairs: findSelfResolvingPairs(rows),
    multiRowEntryGroups: countMultiRowEntryGroups(rows),
    duplicateEntryGroups: countDuplicateEntryGroups(duplicates),
    unhashableRows: rows.filter((row) => canonicalHashOf(row) === '').length,
  };
}

/** Read the live rows ONCE + build the scope view + the global view. */
export async function analyzeScope(
  db: DatabaseAdapter, options: BacklogHashOptions,
): Promise<{ scope: ScopeAnalysis; global: ScopeAnalysis }> {
  const scope = resolveHashScope(options);
  const allRows = await selectLiveRows(db);
  const globalScope: HashScope = { projectScope: '', taskTypes: [] };
  return {
    scope: analyzeRows(filterScopeRows(allRows, scope), scope),
    global: analyzeRows(allRows, globalScope),
  };
}

/**
 * The rows whose hash can be written in this pass.
 *
 * A group resolved by the pass holds ONE live row afterwards (the survivor) ⇒
 * it is hashable. A group beyond the budget still holds several live rows ⇒
 * it is NOT hashable (the index would reject the second write).
 */
export function countHashableRows(analysis: ScopeAnalysis, budget: number): HashableRows {
  const resolvedKeys = new Set(analysis.duplicates.slice(0, budget).map((group) => group.key));
  const writes: HashWrite[] = [];
  for (const group of analysis.groups) {
    if (group.hash === '') continue;
    const remaining = resolvedKeys.has(group.key) ? 1 : group.rows.length;
    if (remaining !== 1) continue;
    writes.push({ id: pickSurvivor(group).id, hash: group.hash });
  }
  return { hashable: writes.length, writes };
}
