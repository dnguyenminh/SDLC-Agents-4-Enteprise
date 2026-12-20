/**
 * SA4E-461 Wave 2 — Bm25Leg unit tests (IC-43, AC2.3/AC2.9).
 *
 * Covers: the MANDATORY scope (fail-closed without a project; FTS results
 * scoped to the authenticated project), the FTS-error surfacing (the leg
 * REJECTS — the silent [] is gone) and the Pega dual-read skip.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../../core.js';
import { Bm25Leg } from '../../legs/Bm25Leg.js';
import { makeHybridDb, seedProject } from '../hybrid-test-fixtures.js';

const PROA = 'proj-bm25-a';
const PROB = 'proj-bm25-b';

describe('SA4E-461 UT — Bm25Leg (IC-43)', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;
  let leg: Bm25Leg;

  beforeEach(async () => {
    db = await makeHybridDb();
    engine = new MemoryEngine(db);
    leg = new Bm25Leg(engine);
    await seedProject(db, PROA, [
      { content: 'the adapter race condition fix', summary: 'adapter race fix' },
      { content: 'unrelated alpha knowledge', summary: 'alpha knowledge' },
    ]);
    await seedProject(db, PROB, [
      { content: 'the adapter race condition in project B', summary: 'adapter race B' },
    ]);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-BM-01: finds the project entries through FTS (SQLite knowledge_fts)', async () => {
    const result = await leg.search('adapter race', { userId: 'tester', projectId: PROA }, { limit: 10 });
    expect(result.leg).toBe('bm25');
    expect(result.rankedEntryIds.length).toBeGreaterThan(0);
    const summaries = await summariesOf(result.rankedEntryIds);
    expect(summaries).toContain('adapter race fix');
  });

  it('UT-BM-02: project isolation — zero cross-tenant FTS hits (AC2.6)', async () => {
    const result = await leg.search('adapter race', { userId: 'tester', projectId: PROA }, { limit: 50 });
    const seeded = await seedIds(PROB);
    for (const id of result.rankedEntryIds) expect(seeded).not.toContain(id);
  });

  it('UT-BM-03: fail-closed — missing projectId refuses (no unfiltered FTS)', async () => {
    const result = await leg.search('adapter race', { userId: 'tester', projectId: '' }, { limit: 10 });
    expect(result.rankedEntryIds).toEqual([]);
  });

  it('UT-BM-04: an FTS failure REJECTS the leg — never a silent [] (AC2.9)', async () => {
    // A stub engine whose FTS path reports an error through the hook: the
    // leg must REJECT (DegradeHandler then logs HYBRID_LEG_ERROR and fusion
    // runs on the remaining legs) — the legacy silent [] is gone.
    const failingEngine = {
      search: async (_q: string, _l: number, _t: string | undefined, _ty: string | undefined,
        _s: unknown, _f: unknown, options?: { onFtsError?: (err: Error) => void }) => {
        options?.onFtsError?.(new Error('fts boom'));
        return [];
      },
    } as unknown as MemoryEngine;
    const failingLeg = new Bm25Leg(failingEngine);
    await expect(
      failingLeg.search('adapter race', { userId: 'tester', projectId: PROA }, { limit: 10 }),
    ).rejects.toThrow('fts boom');
  });

  it('UT-BM-05: the Pega dual-read is skipped (fusion-key integrity)', async () => {
    // symbols_fts does not exist in this fixture — the legacy dual-read
    // would swallow its error and return []; the skip guarantees the leg
    // result carries KB entries ONLY (no foreign id space).
    const result = await leg.search('adapter race', { userId: 'tester', projectId: PROA }, { limit: 10 });
    const rows = await db.allAsync<{ id: number }>(
      `SELECT id FROM knowledge_entries WHERE id IN (${result.rankedEntryIds.join(',') || 'NULL'})`,
    );
    expect(rows.length).toBe(result.rankedEntryIds.length); // every id resolves to a KB entry
  });

  /** The entry ids of a project. */
  async function seedIds(projectId: string): Promise<number[]> {
    const rows = await db.allAsync<{ id: number }>(
      'SELECT id FROM knowledge_entries WHERE project_id = ?', [projectId],
    );
    return rows.map((r) => r.id);
  }

  /** The summaries of entry ids. */
  async function summariesOf(ids: readonly number[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await db.allAsync<{ summary: string }>(
      `SELECT summary FROM knowledge_entries WHERE id IN (${ids.join(',')})`,
    );
    return rows.map((r) => r.summary);
  }
});
