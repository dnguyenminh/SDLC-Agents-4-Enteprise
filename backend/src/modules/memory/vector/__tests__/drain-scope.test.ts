/**
 * The SCOPE and the BUDGET of the drain — SA4E-467 unit tests (TDD §11.5).
 *
 * D24 / HI-1 … HI-4 / V2-3 (TDD v3.2) — the drain has an EXPLICIT scope
 * (`all` | `stale`) and an EXPLICIT budget (`KB_VECTOR_LIMIT`):
 *
 *   - the scope predicate and the backoff predicate are in the SAME
 *     statement (HI-3 / HI-1) — a post-filter would spend the budget on the
 *     wrong rows (the D24 defect: the 244 old tasks eat the whole budget and
 *     the 581 re-embed rows are never processed);
 *   - an invalid scope / budget is a REFUSAL with ZERO writes (HI-2) ⇒ the
 *     validation is PURE and runs before the database is contacted;
 *   - the `scope=stale` run is capped by the number of `needs_reindex = true`
 *     rows measured at the START of the run (BU-1).
 */
import { describe, it, expect } from 'vitest';
import {
  DRAIN_BUDGET_INVALID_CODE,
  DRAIN_SCOPE_ALL,
  DRAIN_SCOPE_INVALID_CODE,
  DRAIN_SCOPE_STALE,
  DEFAULT_DRAIN_LIMIT_ALL,
  DEFAULT_DRAIN_LIMIT_STALE,
  applyStaleCeiling,
  buildCandidateCountSql,
  buildCandidateSql,
  resolveDrainBudget,
  resolveDrainScope,
} from '../../../../../scripts/kb-vector-store/lib/drain/drain-scope.mjs';

describe('SA4E-467 V2-3 — the scope of the drain (SC-1 … SC-3)', () => {
  it('defaults to the `all` scope when nothing is declared', () => {
    const resolved = resolveDrainScope(undefined);
    expect(resolved.ok).toBe(true);
    expect(resolved.scope).toBe(DRAIN_SCOPE_ALL);
    expect(resolved.declared).toBe(false);
  });

  it('accepts the two admissible scopes', () => {
    expect(resolveDrainScope('all').scope).toBe(DRAIN_SCOPE_ALL);
    expect(resolveDrainScope('stale').scope).toBe(DRAIN_SCOPE_STALE);
    expect(resolveDrainScope(' STALE ').scope).toBe(DRAIN_SCOPE_STALE);
  });

  it('REFUSES an unknown scope (never a silent fallback to `all`)', () => {
    const resolved = resolveDrainScope('everything');
    expect(resolved.ok).toBe(false);
    expect(resolved.code).toBe(DRAIN_SCOPE_INVALID_CODE);
    expect(resolved.reason).toContain('everything');
  });

  it('the candidate SELECT carries the scope AND the backoff predicate (HI-3 / HI-1)', () => {
    const sql = buildCandidateSql(DRAIN_SCOPE_STALE);
    expect(sql).toContain("t.task_type = 'VECTOR_EMBEDDING'");
    expect(sql).toContain("t.status = 'PENDING'");
    expect(sql).toContain('(t.next_attempt_at IS NULL OR t.next_attempt_at <= now())');
    expect(sql).toContain("t.content_hash <> ''");
    // ONE statement — the scope is NOT a post-filter.
    expect(sql.match(/SELECT/gi)).toHaveLength(1);
  });

  it('the `all` scope does NOT filter on the content hash', () => {
    const sql = buildCandidateSql(DRAIN_SCOPE_ALL);
    expect(sql).not.toContain("t.content_hash <> ''");
    expect(sql).toContain('(t.next_attempt_at IS NULL OR t.next_attempt_at <= now())');
  });

  it('the candidate SELECT JOINs the entry (the guard needs the CURRENT text — ST-1)', () => {
    const sql = buildCandidateSql(DRAIN_SCOPE_ALL);
    expect(sql).toContain('LEFT JOIN knowledge_entries e ON e.id = t.entry_id');
    expect(sql).toContain('e.summary AS entry_summary');
    expect(sql).toContain('e.content AS entry_content');
    expect(sql).toContain('e.id IS NOT NULL AS entry_exists');
  });

  it('the candidate COUNT publishes BOTH scopes (measured before the claim)', () => {
    const sql = buildCandidateCountSql();
    expect(sql).toContain('all_count');
    expect(sql).toContain('stale_count');
    expect(sql).toContain("t.content_hash <> ''");
    expect(sql).toContain('(t.next_attempt_at IS NULL OR t.next_attempt_at <= now())');
  });
});

describe('SA4E-467 HI-2 — the budget of the drain', () => {
  it('uses the declared defaults (244 for `all`, 1000 for `stale`)', () => {
    expect(resolveDrainBudget(undefined, DRAIN_SCOPE_ALL).limit).toBe(DEFAULT_DRAIN_LIMIT_ALL);
    expect(resolveDrainBudget(undefined, DRAIN_SCOPE_STALE).limit).toBe(DEFAULT_DRAIN_LIMIT_STALE);
    expect(resolveDrainBudget('', DRAIN_SCOPE_ALL).limit).toBe(244);
    expect(resolveDrainBudget('', DRAIN_SCOPE_STALE).limit).toBe(1000);
  });

  it('accepts a declared integer budget', () => {
    const resolved = resolveDrainBudget('10', DRAIN_SCOPE_ALL);
    expect(resolved.ok).toBe(true);
    expect(resolved.limit).toBe(10);
    expect(resolved.declared).toBe(true);
  });

  it('REFUSES a non-numeric, a negative and a fractional budget', () => {
    for (const value of ['abc', '-1', '1.5', 'NaN', 'Infinity']) {
      const resolved = resolveDrainBudget(value, DRAIN_SCOPE_ALL);
      expect(resolved.ok).toBe(false);
      expect(resolved.code).toBe(DRAIN_BUDGET_INVALID_CODE);
    }
  });

  it('REFUSES a `scope=stale` run with a budget of 0 (it could never do anything)', () => {
    const resolved = resolveDrainBudget('0', DRAIN_SCOPE_STALE);
    expect(resolved.ok).toBe(false);
    expect(resolved.code).toBe(DRAIN_BUDGET_INVALID_CODE);
  });

  it('accepts a budget of 0 for the `all` scope (a no-op run is explicit)', () => {
    const resolved = resolveDrainBudget('0', DRAIN_SCOPE_ALL);
    expect(resolved.ok).toBe(true);
    expect(resolved.limit).toBe(0);
  });
});

describe('SA4E-467 BU-1 — the ceiling of the `stale` scope', () => {
  it('caps the declared budget by the stale rows measured at the start', () => {
    expect(applyStaleCeiling(1000, 581, DRAIN_SCOPE_STALE)).toBe(581);
    expect(applyStaleCeiling(100, 581, DRAIN_SCOPE_STALE)).toBe(100);
  });

  it('never claims more than the stale population (0 stale ⇒ 0)', () => {
    expect(applyStaleCeiling(1000, 0, DRAIN_SCOPE_STALE)).toBe(0);
    expect(applyStaleCeiling(1000, -5, DRAIN_SCOPE_STALE)).toBe(0);
  });

  it('does NOT cap the `all` scope (the 244 old tasks are in scope)', () => {
    expect(applyStaleCeiling(244, 581, DRAIN_SCOPE_ALL)).toBe(244);
    expect(applyStaleCeiling(244, 0, DRAIN_SCOPE_ALL)).toBe(244);
  });
});
