/**
 * SA4E-481: Integration tests for scope resolution, NULL-safe upsert,
 * retrieval isolation (SEC-05), and idempotent schema ensure on `makeTempDb()`.
 * Covers STC PBT-04..06, UT-05..07, and IT-01..08.
 */
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTempDb, type TempDb } from './sa4e-testkit.js';
import { createV6SnapshotTables } from './helpers/v6-snapshot-fixture.js';
import { upsertKnowledgeEntry } from '../modules/memory/engine/crud-upsert.js';
import { buildFilterSql } from '../modules/memory/engine/search-filter-sql.js';
import { ensureRefIsolationSchema } from '../modules/memory/refs/ref-isolation-schema-ensure.js';
import { isDirectSharedScope, resolveIngestScope } from '../modules/memory/refs/ref-models.js';

let tmp: TempDb;

beforeEach(async () => {
  tmp = await makeTempDb();
  await createV6SnapshotTables(tmp.engine.getAdapter());
  await ensureRefIsolationSchema(tmp.engine.getAdapter());
});

afterEach(async () => {
  delete process.env.KB_DEFAULT_BRANCHES;
  await tmp.close();
});

async function countByKey(projectId: string | null, refName: string | null, source: string): Promise<number> {
  const row = await tmp.engine.getAdapter().getAsync<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM knowledge_entries WHERE source = ? AND project_id IS ? AND ref_name IS ?',
    [source, projectId, refName],
  );
  return Number(row?.cnt ?? 0);
}

async function queryBranchVisible(projectId: string, refName: string, userId: string): Promise<string[]> {
  const filter = buildFilterSql(undefined, { refName }, '');
  const fallback = buildFilterSql(undefined, { refNameNullOnly: true }, '');
  const sql = `SELECT content FROM knowledge_entries
    WHERE project_id = ? AND archived = 0
      AND (scope != 'USER' OR user_id = ?)
      AND ((${filter.clauses.join(' AND ')}) OR (${fallback.clauses.join(' AND ')}))`;
  const rows = await tmp.engine.getAdapter().allAsync<{ content: string }>(
    sql,
    [projectId, userId, ...filter.params, ...fallback.params],
  );
  return rows.map((r) => r.content).sort();
}

describe('SA4E-481 scope resolution & SEC-11 guard', () => {
  // STC: UT-05 / UT-07 — Default WORKSPACE on feature branch, PROJECT on main/sentinel
  it('UT-05: resolves WORKSPACE on feature branches and PROJECT on default/sentinel', () => {
    expect(resolveIngestScope(undefined, 'SA4E-445')).toBe('WORKSPACE');
    expect(resolveIngestScope(undefined, 'main')).toBe('PROJECT');
    expect(resolveIngestScope(undefined, 'detached')).toBe('PROJECT');
    expect(resolveIngestScope(undefined, null)).toBe('PROJECT');
    expect(resolveIngestScope('USER', 'SA4E-445')).toBe('USER');
    process.env.KB_DEFAULT_BRANCHES = 'main,release/2.x';
    expect(resolveIngestScope(undefined, 'release/2.x')).toBe('PROJECT');
  });

  // STC: UT-06 / PBT-04 — Case-insensitive direct SHARED rejection
  it('PBT-04/UT-06: rejects direct SHARED scope case-insensitively on any branch', () => {
    for (const s of ['SHARED', 'shared', 'Shared', '  sHaReD  ']) {
      expect(isDirectSharedScope(s)).toBe(true);
    }
    expect(isDirectSharedScope('WORKSPACE')).toBe(false);
    expect(isDirectSharedScope('PROJECT')).toBe(false);
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z][A-Za-z0-9_-]{0,20}$/), (branch) => {
        if (branch === 'main' || branch === 'master' || branch === 'detached' || branch === 'workspace') return;
        expect(resolveIngestScope(undefined, branch)).toBe('WORKSPACE');
      }),
      { numRuns: 50 },
    );
  });
});

describe('SA4E-481 NULL-safe upsert & schema idempotency', () => {
  // STC: PBT-05 — NULL-safe upsert replaces without duplicates
  it('PBT-05: re-ingest with same (project_id, ref_name, source) replaces row', async () => {
    const adapter = tmp.engine.getAdapter();
    const cases: Array<[string | null, string | null, string]> = [
      ['sa4e', 'SA4E-445', 'docs/a.md'],
      ['sa4e', null, 'docs/b.md'],
      [null, null, 'notes/personal.md'],
    ];
    for (const [projectId, refName, source] of cases) {
      const id1 = await upsertKnowledgeEntry(adapter, {
        project_id: projectId, ref_name: refName, source,
        content: 'v1', summary: 's1', type: 'DECISION', scope: 'WORKSPACE',
      });
      const id2 = await upsertKnowledgeEntry(adapter, {
        project_id: projectId, ref_name: refName, source,
        content: 'v2', summary: 's2', type: 'DECISION', scope: 'WORKSPACE',
      });
      expect(id2).toBe(id1);
      expect(await countByKey(projectId, refName, source)).toBe(1);
    }
  });

  it('upsert separates same source across distinct branches', async () => {
    const adapter = tmp.engine.getAdapter();
    const idA = await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: 'feat-a', source: 'README.md',
      content: 'branch A', summary: 'A', type: 'DECISION', scope: 'WORKSPACE',
    });
    const idB = await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: 'feat-b', source: 'README.md',
      content: 'branch B', summary: 'B', type: 'DECISION', scope: 'WORKSPACE',
    });
    expect(idA).not.toBe(idB);
    expect(await countByKey('sa4e', 'feat-a', 'README.md')).toBe(1);
    expect(await countByKey('sa4e', 'feat-b', 'README.md')).toBe(1);
  });

  it('ensureRefIsolationSchema is idempotent when invoked twice consecutively', async () => {
    const adapter = tmp.engine.getAdapter();
    await expect(ensureRefIsolationSchema(adapter)).resolves.toBeUndefined();
    await expect(ensureRefIsolationSchema(adapter)).resolves.toBeUndefined();
    const tables = await adapter.getTableNames();
    expect(tables).toContain('kb_ref_finalize_audit');
    expect(tables).toContain('knowledge_chunk');
  });
});

describe('SA4E-481 retrieval isolation (SEC-05)', () => {
  // STC: PBT-06 — Branch A sees A + NULL fallback, never B, preserves user_id isolation
  it('PBT-06: branch A sees A + NULL fallback, never leaks B or other user private notes', async () => {
    const adapter = tmp.engine.getAdapter();
    await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: 'branch-A', source: 's1', content: 'A-doc', summary: 'A', type: 'DECISION', scope: 'WORKSPACE', user_id: 'u1',
    });
    await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: 'branch-B', source: 's1', content: 'B-doc', summary: 'B', type: 'DECISION', scope: 'WORKSPACE', user_id: 'u1',
    });
    await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: null, source: 's-proj', content: 'NULL-proj', summary: 'P', type: 'DECISION', scope: 'PROJECT', user_id: 'u1',
    });
    await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: null, source: 's-u1', content: 'NULL-u1-note', summary: 'N1', type: 'DECISION', scope: 'USER', user_id: 'u1',
    });
    await upsertKnowledgeEntry(adapter, {
      project_id: 'sa4e', ref_name: null, source: 's-u2', content: 'NULL-u2-note', summary: 'N2', type: 'DECISION', scope: 'USER', user_id: 'u2',
    });
    const visible = await queryBranchVisible('sa4e', 'branch-A', 'u1');
    expect(visible).toEqual(['A-doc', 'NULL-proj', 'NULL-u1-note']);
    expect(visible).not.toContain('B-doc');
    expect(visible).not.toContain('NULL-u2-note');
  });
});
