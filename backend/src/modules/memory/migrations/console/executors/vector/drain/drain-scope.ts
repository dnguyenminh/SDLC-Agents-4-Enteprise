/**
 * SA4E-467 / SA4E-479 — the SCOPE and the BUDGET of the drain (TDD §11.5, D24 / HI-1 … HI-4),
 * moved from scripts/kb-vector-store/lib/drain/drain-scope.mjs. PURE — no I/O.
 * An invalid scope / budget aborts BEFORE the first write; scope=stale is capped by the
 * needs_reindex rows measured at the start of the run (BU-1).
 */

/** Claim EVERY VECTOR_EMBEDDING PENDING task (the default). */
export const DRAIN_SCOPE_ALL = 'all';
/** Claim ONLY the tasks the re-enqueue created. */
export const DRAIN_SCOPE_STALE = 'stale';
/** The two admissible scopes. */
export const DRAIN_SCOPES: readonly string[] = Object.freeze([DRAIN_SCOPE_ALL, DRAIN_SCOPE_STALE]);
/** Refusal code of an unknown scope (HI-2). */
export const DRAIN_SCOPE_INVALID_CODE = 'KB_VECTOR_DRAIN_SCOPE_INVALID';
/** Refusal code of an invalid budget (HI-2). */
export const DRAIN_BUDGET_INVALID_CODE = 'KB_VECTOR_DRAIN_BUDGET_INVALID';
/** Default budget of scope=all — the size of its population (BU-3). */
export const DEFAULT_DRAIN_LIMIT_ALL = 244;
/** Default budget of scope=stale (BU-2). */
export const DEFAULT_DRAIN_LIMIT_STALE = 1000;

/** Resolve the scope; an unknown value is a REFUSAL, never a fallback (SC-1). */
export function resolveDrainScope(raw: string | undefined | null): Record<string, any> {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '') return { ok: true, scope: DRAIN_SCOPE_ALL, declared: false };
  if (DRAIN_SCOPES.includes(value)) return { ok: true, scope: value, declared: true };
  return {
    ok: false, code: DRAIN_SCOPE_INVALID_CODE,
    reason: `unknown KB_VECTOR_DRAIN_SCOPE '${raw}' — the scope must be one of ${DRAIN_SCOPES.join(' | ')}`,
  };
}

/** Resolve the budget; non-integer / negative values and stale+0 are REFUSALS (HI-2). */
export function resolveDrainBudget(raw: string | undefined | null, scope: string): Record<string, any> {
  const declared = (raw ?? '').trim();
  const fallback = scope === DRAIN_SCOPE_STALE ? DEFAULT_DRAIN_LIMIT_STALE : DEFAULT_DRAIN_LIMIT_ALL;
  if (declared === '') return { ok: true, limit: fallback, declared: false, fallback };
  const value = Number(declared);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    return { ok: false, code: DRAIN_BUDGET_INVALID_CODE, reason: `KB_VECTOR_LIMIT must be an integer >= 0 (measured '${declared}')` };
  }
  if (scope === DRAIN_SCOPE_STALE && value === 0) {
    return { ok: false, code: DRAIN_BUDGET_INVALID_CODE, reason: 'a scope=stale run needs a budget > 0 — the declared value for T+3-3 is 1000' };
  }
  return { ok: true, limit: value, declared: true, fallback };
}

/** The scope predicate of the candidate SELECT (SC-3 / HI-3; stale = content_hash <> ''). */
export function scopePredicate(scope: string): string {
  return scope === DRAIN_SCOPE_STALE ? "AND t.content_hash <> ''" : '';
}

/** The candidate SELECT: scope + backoff in ONE statement, entry text joined in (ST-1). */
export function buildCandidateSql(scope: string): string {
  return `SELECT t.id, t.entry_id, t.payload, t.retry_count, t.max_retries, t.content_hash,
                e.id IS NOT NULL AS entry_exists,
                e.summary AS entry_summary, e.content AS entry_content
           FROM pending_tasks t
           LEFT JOIN knowledge_entries e ON e.id = t.entry_id
          WHERE t.task_type = 'VECTOR_EMBEDDING'
            AND t.status = 'PENDING'
            AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now())
            ${scopePredicate(scope)}
          ORDER BY t.priority DESC, t.created_at ASC
          LIMIT $1`;
}

/** The candidate COUNT per scope, measured BEFORE the claim. */
export function buildCandidateCountSql(): string {
  return `SELECT COUNT(*)::int AS all_count,
                 COUNT(*) FILTER (WHERE t.content_hash <> '')::int AS stale_count
            FROM pending_tasks t
           WHERE t.task_type = 'VECTOR_EMBEDDING'
             AND t.status = 'PENDING'
             AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now())`;
}

/** The number of the rows that still need a re-embed (the BU-1 ceiling). */
export const STALE_VECTOR_ROWS_SQL = 'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE needs_reindex = TRUE';

/** BU-1: a scope=stale run may never claim more than the stale rows measured at start. */
export function applyStaleCeiling(limit: number, staleRows: number, scope: string): number {
  if (scope !== DRAIN_SCOPE_STALE) return limit;
  const ceiling = Number(staleRows);
  if (!Number.isFinite(ceiling) || ceiling <= 0) return 0;
  return Math.min(limit, Math.trunc(ceiling));
}
