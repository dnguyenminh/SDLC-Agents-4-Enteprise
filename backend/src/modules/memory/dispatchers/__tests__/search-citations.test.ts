/**
 * SA4E-462 B1 — mem_citations is tenant-scoped: a caller in project B never
 * sees, ranks or cites project A's entries; no scope context fails closed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { makeGenerationDb } from '../../generation/__tests__/gen-fixtures.js';
import { handleCitations } from '../search-citations.js';
import type { ScopeContext } from '../../models.js';

const ctxOf = (projectId: string): ScopeContext =>
  ({ userId: 'u1', projectId } as unknown as ScopeContext);

async function seed(db: SqliteAdapter, project: string, summary: string): Promise<number> {
  const r = await db.runAsync(
    `INSERT INTO knowledge_entries (content, summary, type, scope, project_id) VALUES (?, ?, 'DECISION', 'PROJECT', ?)`,
    [`content ${summary}`, summary, project],
  );
  return Number(r.lastInsertRowid);
}

describe('handleCitations tenant isolation', () => {
  let db: SqliteAdapter;
  let idA: number;
  let idB: number;
  beforeEach(async () => {
    db = await makeGenerationDb();
    idA = await seed(db, 'proj-a', 'secret-a');
    idB = await seed(db, 'proj-b', 'visible-b');
  });

  it('uncited lists only the caller project entries', async () => {
    const out = JSON.parse(await handleCitations({ action: 'uncited' }, db, ctxOf('proj-b')));
    expect(out).toEqual([{ entry_id: idB, summary: 'visible-b' }]);
  });

  it('most_cited excludes other projects', async () => {
    await handleCitations({ action: 'record', entry_id: idA, cited_by: 'x', context: 'c' }, db, ctxOf('proj-a'));
    await handleCitations({ action: 'record', entry_id: idB, cited_by: 'x', context: 'c' }, db, ctxOf('proj-b'));
    const out = JSON.parse(await handleCitations({ action: 'most_cited' }, db, ctxOf('proj-b')));
    expect(out.map((r: { entry_id: number }) => r.entry_id)).toEqual([idB]);
  });

  it('record refuses an entry the caller cannot read', async () => {
    const res = await handleCitations({ action: 'record', entry_id: idA, cited_by: 'x' }, db, ctxOf('proj-b'));
    expect(res).toContain('Not found');
    expect(await db.allAsync('SELECT 1 FROM citations')).toHaveLength(0);
  });

  it('fails closed without a scope context', async () => {
    expect(await handleCitations({ action: 'uncited' }, db)).toContain('scope context required');
  });
});
