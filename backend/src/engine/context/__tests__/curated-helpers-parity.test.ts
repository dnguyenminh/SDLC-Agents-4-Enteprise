/**
 * SA4E-461 Wave 2 — curated-context memory leg parity tests (IC-53, AC2.9).
 *
 * The old path queried the SQLite-only `knowledge_fts` on EVERY engine and
 * swallowed errors into an empty result — a silent parity gap on PostgreSQL.
 * These tests pin: (1) the engine branch (sqlite => knowledge_fts, postgres
 * => tsvector_content), (2) errors are surfaced (rethrown + logged), never
 * swallowed, (3) the fail-closed project gate is unchanged.
 */
import { describe, it, expect, vi } from 'vitest';
import { searchMemory } from '../curated-helpers.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

const ANALYSIS = { ftsQuery: 'adapter race', keywords: ['adapter', 'race'] };

/** A recording stub adapter — captures the SQL + params of every query. */
function stubAdapter(engine: 'sqlite' | 'postgresql', rows: unknown[] = [], failWith?: Error) {
  const queries: string[] = [];
  const paramsList: unknown[][] = [];
  const adapter = {
    getEngine: () => engine,
    allAsync: async (sql: string, params?: unknown[]) => {
      queries.push(sql);
      paramsList.push(params ?? []);
      if (failWith) throw failWith;
      return rows;
    },
  } as unknown as DatabaseAdapter;
  return { adapter, queries, paramsList };
}

describe('SA4E-461 UT — curated-helpers searchMemory parity (IC-53/AC2.9)', () => {
  it('UT-CH-01: SQLite leg queries knowledge_fts (shape unchanged)', async () => {
    const { adapter, queries } = stubAdapter('sqlite', [
      { id: 1, content: 'c', summary: 's', type: 'CONTEXT', tags: '', created_at: '' },
    ]);
    const result = await searchMemory(ANALYSIS, adapter, 'proj-1');
    expect(queries.length).toBe(1);
    expect(queries[0]).toContain('knowledge_fts');
    expect(result.results.length).toBe(1);
    expect(result.results[0].name).toBe('s');
  });

  it('UT-CH-02: PostgreSQL leg queries tsvector_content (NOT knowledge_fts)', async () => {
    const { adapter, queries } = stubAdapter('postgresql', [
      { id: 1, content: 'c', summary: 's', type: 'CONTEXT', tags: '', created_at: '' },
    ]);
    const result = await searchMemory(ANALYSIS, adapter, 'proj-1');
    expect(queries.length).toBe(1);
    expect(queries[0]).toContain('tsvector_content');
    expect(queries[0]).toContain('plainto_tsquery');
    expect(queries[0]).not.toContain('knowledge_fts');
    expect(result.results.length).toBe(1);
  });

  it('UT-CH-03: the query is PARAMETERISED — never interpolated into SQL', async () => {
    const { adapter, queries, paramsList } = stubAdapter('postgresql', []);
    await searchMemory({ ftsQuery: '', keywords: ["ad'min", 'race*'] }, adapter, 'proj-1');
    // The SQL template holds placeholders only; the query rides the params.
    expect(queries[0]).not.toContain("ad'min");
    expect(paramsList[0].join(' ')).toContain('race*');
  });

  it('UT-CH-04: an empty sanitized query short-circuits (no PG query)', async () => {
    const { adapter, queries } = stubAdapter('postgresql', []);
    const result = await searchMemory({ ftsQuery: '', keywords: ['!!!', '???'] }, adapter, 'proj-1');
    expect(queries.length).toBe(0);
    expect(result.results).toEqual([]);
  });

  it('UT-CH-05: errors are SURFACED (rethrown) — never a silent [] (IC-53)', async () => {
    const { adapter } = stubAdapter('postgresql', [], new Error('pg down'));
    await expect(searchMemory(ANALYSIS, adapter, 'proj-1')).rejects.toThrow('pg down');
  });

  it('UT-CH-06: the fail-closed project gate is unchanged (!projectId => [])', async () => {
    const { adapter, queries } = stubAdapter('sqlite');
    const result = await searchMemory(ANALYSIS, adapter, undefined);
    expect(result.results).toEqual([]);
    expect(queries.length).toBe(0); // no query without a tenant scope
  });

  it('UT-CH-07: the project predicate rides EVERY query (tenant scope)', async () => {
    for (const engine of ['sqlite', 'postgresql'] as const) {
      const { adapter, queries } = stubAdapter(engine, []);
      await searchMemory(ANALYSIS, adapter, 'proj-9');
      expect(queries[0]).toContain('project_id = ?');
    }
  });
});
