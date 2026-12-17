/**
 * drain-scope.mjs — the SCOPE and the BUDGET of the drain (SA4E-467 TDD §11.5).
 *
 * D24 (v3.1) / HI-1 … HI-4 / V2-3 (v3.2) — the drain has an EXPLICIT scope
 * (`all` | `stale`) and an EXPLICIT budget (`KB_VECTOR_LIMIT`):
 *
 *   - the scope predicate is part of the candidate SELECT (HI-3) — a
 *     post-filter would spend the budget on the wrong rows (the D24 defect:
 *     the 244 old tasks eat the whole budget and the 581 re-embed rows are
 *     never processed);
 *   - the backoff predicate (`next_attempt_at`) is part of the SAME statement
 *     (HI-1) — a task inside its backoff window is not a candidate;
 *   - an invalid scope / budget ABORTS BEFORE THE FIRST WRITE (HI-2) ⇒ the
 *     validation is PURE and runs before the database is even contacted;
 *   - the `scope=stale` run is capped by the number of `needs_reindex = true`
 *     rows measured at the START of the run (BU-1) ⇒ it may never claim more
 *     than the stale population.
 *
 * PURE — no I/O. The module is unit-tested directly.
 */

/** The scope that claims EVERY `VECTOR_EMBEDDING` PENDING task (the default). */
export const DRAIN_SCOPE_ALL = 'all';

/** The scope that claims ONLY the tasks the re-enqueue created. */
export const DRAIN_SCOPE_STALE = 'stale';

/** The two admissible scopes. */
export const DRAIN_SCOPES = Object.freeze([DRAIN_SCOPE_ALL, DRAIN_SCOPE_STALE]);

/** The refusal code of an unknown scope (HI-2). */
export const DRAIN_SCOPE_INVALID_CODE = 'KB_VECTOR_DRAIN_SCOPE_INVALID';

/** The refusal code of an invalid budget (HI-2). */
export const DRAIN_BUDGET_INVALID_CODE = 'KB_VECTOR_DRAIN_BUDGET_INVALID';

/** The default budget of the `scope=all` drain — the size of its population (BU-3). */
export const DEFAULT_DRAIN_LIMIT_ALL = 244;

/** The default budget of the `scope=stale` drain (BU-2 — the T+3-3 value). */
export const DEFAULT_DRAIN_LIMIT_STALE = 1000;

/**
 * Resolve the scope of the run.
 *
 * The scope is EXPLICIT, never inferred (SC-1): an unknown value is a
 * REFUSAL, not a fallback to `all`.
 */
export function resolveDrainScope(raw) {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '') return { ok: true, scope: DRAIN_SCOPE_ALL, declared: false };
  if (DRAIN_SCOPES.includes(value)) return { ok: true, scope: value, declared: true };
  return {
    ok: false,
    code: DRAIN_SCOPE_INVALID_CODE,
    reason: `unknown KB_VECTOR_DRAIN_SCOPE '${raw}' — the scope must be one of ${DRAIN_SCOPES.join(' | ')}`,
  };
}

/**
 * Resolve the budget of the run.
 *
 * A non-numeric / negative / fractional value is a REFUSAL (HI-2). A
 * `scope=stale` run with a budget of `0` is a REFUSAL too — it could never
 * process anything, and a reader would mistake it for "the scope was
 * processed".
 */
export function resolveDrainBudget(raw, scope) {
  const declared = (raw ?? '').trim();
  const fallback = scope === DRAIN_SCOPE_STALE ? DEFAULT_DRAIN_LIMIT_STALE : DEFAULT_DRAIN_LIMIT_ALL;
  if (declared === '') return { ok: true, limit: fallback, declared: false, fallback };
  const value = Number(declared);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    return {
      ok: false,
      code: DRAIN_BUDGET_INVALID_CODE,
      reason: `KB_VECTOR_LIMIT must be an integer >= 0 (measured '${declared}')`,
    };
  }
  if (scope === DRAIN_SCOPE_STALE && value === 0) {
    return {
      ok: false,
      code: DRAIN_BUDGET_INVALID_CODE,
      reason: 'a scope=stale run needs a budget > 0 — the declared value for T+3-3 is 1000',
    };
  }
  return { ok: true, limit: value, declared: true, fallback };
}

/**
 * The scope predicate of the candidate SELECT (SC-3 / HI-3).
 *
 * `stale` is discriminated by `content_hash <> ''` — the ONLY discriminator
 * that separates the two populations on the measured corpus (SC-4): the 244
 * old tasks carry `content_hash = ''` and the re-enqueued tasks carry the
 * sha256 of the entry's current text.
 */
export function scopePredicate(scope) {
  return scope === DRAIN_SCOPE_STALE ? "AND t.content_hash <> ''" : '';
}

/**
 * The candidate SELECT — the scope AND the backoff predicate are in the SAME
 * statement (HI-3 / HI-1), and the entry's CURRENT text is JOINed in so that
 * the stale-text guard has it (ST-1).
 */
export function buildCandidateSql(scope) {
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

/** The candidate COUNT per scope — measured BEFORE the claim (the report contract). */
export function buildCandidateCountSql() {
  return `SELECT COUNT(*)::int AS all_count,
                 COUNT(*) FILTER (WHERE t.content_hash <> '')::int AS stale_count
            FROM pending_tasks t
           WHERE t.task_type = 'VECTOR_EMBEDDING'
             AND t.status = 'PENDING'
             AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now())`;
}

/** The number of the rows that still need a re-embed (the BU-1 ceiling). */
export const STALE_VECTOR_ROWS_SQL =
  'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE needs_reindex = TRUE';

/**
 * Apply the BU-1 ceiling — a `scope=stale` run may never claim more than the
 * number of `needs_reindex = true` rows measured at the start of the run.
 */
export function applyStaleCeiling(limit, staleRows, scope) {
  if (scope !== DRAIN_SCOPE_STALE) return limit;
  const ceiling = Number(staleRows);
  if (!Number.isFinite(ceiling) || ceiling <= 0) return 0;
  return Math.min(limit, Math.trunc(ceiling));
}
