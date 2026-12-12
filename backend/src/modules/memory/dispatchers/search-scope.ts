/** SA4E-445 JJ14 — the `scope` argument of `mem_search`.
 *
 * The tool schema has advertised a `scope` filter since SA4E-26, but no layer
 * ever read it: `mem_search({ query, scope: 'USER' })` happily returned
 * `Scope: PROJECT` rows. IsolationLayer.buildReadFilter still decides which
 * scopes the caller may SEE; this module narrows what the caller explicitly
 * ASKED for on top of that isolation.
 */
import type { KBScope, SearchResult } from '../models.js';

/** Meta value meaning "every scope visible to the caller" (SA4E-26 semantics). */
export const SCOPE_ALL = 'all';

/** Valid scope values that callers may request (matches KBScope + 'all' meta). */
const VALID_SCOPES: readonly (KBScope | 'all')[] = ['USER', 'WORKSPACE', 'PROJECT', 'SHARED', 'all'];

/**
 * Normalize a scope argument: trim, uppercase, validate.
 * Returns undefined for invalid/empty, or the normalized scope string.
 */
function normalizeScopeArg(arg: string | undefined): KBScope | 'all' | undefined {
  if (!arg) return undefined;
  const cleaned = arg.trim().toUpperCase();
  // Special case: 'ALL' (meta value) -> 'all' (lowercase for consistency)
  if (cleaned === 'ALL') return 'all';
  return VALID_SCOPES.includes(cleaned as KBScope) ? (cleaned as KBScope) : undefined;
}

/** Over-fetch factor. The SQL LIMIT is applied BEFORE the scope filter runs,
 * so asking for a rare scope with limit=10 could otherwise return 0 rows
 * out of a 10-row first page of wrong-scope hits.
 */
const OVER_FETCH_FACTOR = 4;
const MAX_FETCH = 200;

/**
 * True when the caller asked for one concrete scope (not 'all', not absent).
 * Invalid scope values are treated as absent (fail-open to preserve backward compat).
 */
export function isConcreteScope(scope: string | undefined): boolean {
  const normalized = normalizeScopeArg(scope);
  return Boolean(normalized) && normalized !== SCOPE_ALL;
}

/** Row count to request from the engine so `limit` survives the scope filter. */
export function scopeFetchLimit(limit: number, scope: string | undefined): number {
  if (!isConcreteScope(scope)) return limit;
  return Math.min(limit * OVER_FETCH_FACTOR, MAX_FETCH);
}

/**
 * The concrete, normalized scope to filter by, or undefined (no filter).
 * Returns 'all' for caller asking "all scopes", or undefined for invalid input.
 */
export function resolveScope(scope: string | undefined): KBScope | 'all' | undefined {
  return normalizeScopeArg(scope);
}

/**
 * Normalized scope of one result row. Rows without an explicit scope are
 * reported as 'USER' by the search output (`scope ?? 'USER'`), so the same
 * convention applies here — otherwise `scope: 'USER'` would never match them.
 */
function resultScope(entry: SearchResult['entry']): string {
  return entry.scope ?? 'USER';
}

/** Drop results outside the requested scope (no-op for 'all' / absent / invalid). */
export function applyScopeFilter(
  results: SearchResult[],
  scope: string | undefined,
): SearchResult[] {
  const normalized = normalizeScopeArg(scope);
  if (!normalized || normalized === SCOPE_ALL) return results;
  return results.filter((r) => resultScope(r.entry) === normalized);
}