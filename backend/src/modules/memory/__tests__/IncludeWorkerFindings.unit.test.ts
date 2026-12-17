/**
 * SA4E-468 — unit tests for the `include_worker_findings` contract:
 * the argument schema, the fail-closed validator and the SQL builder
 * (TDD §9.2 contract · §9.3 validation · §9.4 SQL).
 *
 * The default (no flag) behaviour must stay bit-for-bit identical to the
 * pre-468 behaviour — these tests pin that down.
 */
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_EXCLUDED_TYPES, WORKER_FINDING_TYPE, WORKER_TASK_TYPE,
  parseSearchFilters, validateWorkerFindingsRequest,
} from '../search-filters.js';
import { buildFilterSql } from '../engine/search-filter-sql.js';

const PREFIX = 'worker-findings/11111111-1111-1111-1111-111111111111/';

describe('SA4E-468 UT — include_worker_findings contract', () => {
  it('E-6: without the flag the default exclusion is bit-for-bit unchanged', () => {
    const sql = buildFilterSql(undefined, undefined);
    expect(sql.params).toEqual([...DEFAULT_EXCLUDED_TYPES]);
    expect(sql.params).toEqual([WORKER_FINDING_TYPE, WORKER_TASK_TYPE]);
    expect(sql.clauses).toHaveLength(1);
    expect(sql.clauses[0]).toContain('NOT IN');
  });

  it('SQL: the flag on excludes only WORKER_TASK and always ANDs the source prefix', () => {
    const sql = buildFilterSql(undefined, { includeWorkerFindings: true, sourcePrefix: PREFIX });
    expect(sql.params).toEqual([WORKER_TASK_TYPE, `${PREFIX}%`]);
    expect(sql.clauses[0]).toContain('NOT IN');
    expect(sql.clauses.some((c) => c.includes("LIKE ? ESCAPE '!'"))).toBe(true);
  });

  it('SQL: the options object carries the flag as well (the dispatcher path)', () => {
    const sql = buildFilterSql(undefined, { sourcePrefix: PREFIX }, 'ke', { includeWorkerFindings: true });
    expect(sql.params).toEqual([WORKER_TASK_TYPE, `${PREFIX}%`]);
    expect(sql.clauses[0]).toContain('ke.type');
    expect(sql.clauses.some((c) => c.includes("ke.source LIKE ? ESCAPE '!'"))).toBe(true);
  });

  it('SQL: the source prefix is escaped before it reaches the SQL', () => {
    const sql = buildFilterSql(undefined, { includeWorkerFindings: true, sourcePrefix: 'worker-findings/11111111_1111/' });
    expect(sql.params[1]).toBe('worker-findings/11111111!_1111/%');
  });

  it('SQL âm: the flag without a prefix throws instead of building a broad query', () => {
    expect(() => buildFilterSql(undefined, { includeWorkerFindings: true }))
      .toThrow(/include_worker_findings requires source_prefix/);
    expect(() => buildFilterSql(undefined, undefined, 'ke', { includeWorkerFindings: true }))
      .toThrow(/include_worker_findings requires source_prefix/);
  });

  it('validate: the flag off (or absent) keeps the old behaviour', () => {
    expect(validateWorkerFindingsRequest(undefined, undefined)).toEqual({ ok: true });
    expect(validateWorkerFindingsRequest(false, undefined)).toEqual({ ok: true });
  });

  it('validate: the flag on without a prefix is rejected', () => {
    expect(validateWorkerFindingsRequest(true, undefined)).toEqual({
      ok: false,
      error: 'include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")',
    });
  });

  it('validate: the flag on with a malformed prefix is rejected', () => {
    const expected = 'include_worker_findings requires a session-shaped source_prefix '
      + '(worker-findings|worker-verdicts|temp-kb)/<uuid>/';
    expect(validateWorkerFindingsRequest(true, 'worker-findings/not-a-uuid/')).toEqual({ ok: false, error: expected });
    expect(validateWorkerFindingsRequest(true, 'worker-findings/')).toEqual({ ok: false, error: expected });
    expect(validateWorkerFindingsRequest(true, 'temp-kb/not-a-uuid/')).toEqual({ ok: false, error: expected });
  });

  it('validate: the flag on with a session-shaped prefix is accepted', () => {
    expect(validateWorkerFindingsRequest(true, PREFIX)).toEqual({ ok: true });
    expect(validateWorkerFindingsRequest(true, 'worker-verdicts/abcdef12-0000-0000-0000-000000000000/')).toEqual({ ok: true });
    expect(validateWorkerFindingsRequest(true, 'temp-kb/11111111-1111-1111-1111-111111111111/x')).toEqual({ ok: true });
  });

  it('schema: a non-boolean flag is rejected, a boolean is parsed into BOTH places', () => {
    expect(parseSearchFilters({ include_worker_findings: 'yes' })).toHaveProperty('error');
    expect(parseSearchFilters({ include_worker_findings: 1 })).toHaveProperty('error');
    const parsed = parseSearchFilters({ include_worker_findings: true, source_prefix: PREFIX });
    expect(parsed).not.toHaveProperty('error');
    if (!('error' in parsed)) {
      expect(parsed.includeWorkerFindings).toBe(true);
      expect(parsed.filters.includeWorkerFindings).toBe(true);
    }
  });

  it('schema: the flag is undefined by default (the old behaviour)', () => {
    const parsed = parseSearchFilters({ query: 'x' });
    expect(parsed).not.toHaveProperty('error');
    if (!('error' in parsed)) {
      expect(parsed.includeWorkerFindings).toBeUndefined();
      expect(parsed.filters.includeWorkerFindings).toBeUndefined();
    }
  });

  it('parse does NOT reject the flag without a prefix (the dispatcher gate does)', () => {
    expect(parseSearchFilters({ include_worker_findings: true })).not.toHaveProperty('error');
  });
});
