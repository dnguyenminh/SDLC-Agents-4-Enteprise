/**
 * SA4E-461 Wave 2 — VectorLeg unit tests (IC-42, AC2.1/AC2.2/AC2.10).
 *
 * Covers: the MANDATORY project predicate (two projects, zero cross-tenant),
 * fail-closed refusal without a project, corrupt-vector skip WITH a log, the
 * model/needs_reindex/dimension filters and the overfetch limit.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { VectorLeg } from '../../legs/VectorLeg.js';
import { deterministicVector, makeHybridDb, seedProject } from '../hybrid-test-fixtures.js';

const PROA = 'proj-vec-a';
const PROB = 'proj-vec-b';

describe('SA4E-461 UT — VectorLeg (IC-42)', () => {
  let db: SqliteAdapter;
  let leg: VectorLeg;

  beforeEach(async () => {
    db = await makeHybridDb();
    leg = new VectorLeg(db);
    await seedProject(db, PROA, [
      { content: 'alpha content', summary: 'alpha one' },
      { content: 'beta content', summary: 'beta one' },
      { content: 'gamma content', summary: 'gamma one' },
    ]);
    await seedProject(db, PROB, [
      { content: 'delta content', summary: 'delta one' },
      { content: 'epsilon content', summary: 'epsilon one' },
    ]);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-VL-01: ranks the project vectors by cosine (similarity desc)', async () => {
    const query = deterministicVector(PROA, 0);
    const result = await leg.search(query, PROA, 10);
    expect(result.leg).toBe('vector');
    expect(result.rankedEntryIds.length).toBe(3);
    const sims = result.similarities!;
    const ordered = result.rankedEntryIds.map((id) => sims.get(id)!);
    for (let i = 1; i < ordered.length; i++) expect(ordered[i - 1]).toBeGreaterThanOrEqual(ordered[i]);
    // The query IS entry 0's direction => the first result is its own entry.
    const seeded = await seedIds(PROA);
    expect(result.rankedEntryIds[0]).toBe(seeded.entryIds[0]);
  });

  it('UT-VL-02: project isolation — zero cross-tenant vectors (AC2.6 predicate)', async () => {
    const queryA = deterministicVector(PROA, 0);
    const resultA = await leg.search(queryA, PROA, 50);
    const seededB = await seedIds(PROB);
    for (const id of resultA.rankedEntryIds) {
      expect(seededB.entryIds).not.toContain(id);
    }
    expect(resultA.rankedEntryIds.length).toBe(3); // only A's entries
  });

  it('UT-VL-03: fail-closed — missing projectId refuses (empty, no read)', async () => {
    const result = await leg.search(deterministicVector(PROA, 0), '', 10);
    expect(result.rankedEntryIds).toEqual([]);
  });

  it('UT-VL-04: a corrupt stored vector is skipped (wrong byte size)', async () => {
    // Corrupt the first vector of A (truncate the BLOB) — the leg must skip
    // it WITH a warn, never truncate into a wrong score.
    const seeded = await seedIds(PROA);
    await db.runAsync('UPDATE knowledge_chunk_vector SET embedding = x\'0000\' WHERE chunk_id = ?', [seeded.chunkIds[0]]);
    const result = await leg.search(deterministicVector(PROA, 0), PROA, 10);
    expect(result.rankedEntryIds).not.toContain(seeded.entryIds[0]);
    expect(result.rankedEntryIds.length).toBe(2);
  });

  it('UT-VL-05: needs_reindex rows are excluded from candidates', async () => {
    const seeded = await seedIds(PROA);
    await db.runAsync('UPDATE knowledge_chunk_vector SET needs_reindex = 1 WHERE chunk_id = ?', [seeded.chunkIds[1]]);
    const result = await leg.search(deterministicVector(PROA, 0), PROA, 10);
    expect(result.rankedEntryIds).not.toContain(seeded.entryIds[1]);
    expect(result.rankedEntryIds.length).toBe(2);
  });

  it('UT-VL-06: rows of a foreign model are excluded', async () => {
    const seeded = await seedIds(PROA);
    await db.runAsync(`UPDATE knowledge_chunk_vector SET model = 'sin-hash-fallback' WHERE chunk_id = ?`, [seeded.chunkIds[2]]);
    const result = await leg.search(deterministicVector(PROA, 0), PROA, 10);
    expect(result.rankedEntryIds).not.toContain(seeded.entryIds[2]);
    expect(result.rankedEntryIds.length).toBe(2);
  });

  it('UT-VL-07: the limit slices the ranked list (overfetch contract)', async () => {
    const result = await leg.search(deterministicVector(PROA, 0), PROA, 2);
    expect(result.rankedEntryIds.length).toBe(2);
  });

  /** The seeded ids of a project (lookup by summary — fixtures are deterministic). */
  async function seedIds(projectId: string): Promise<{ entryIds: number[]; chunkIds: number[] }> {
    const rows = await db.allAsync<{ id: number }>(
      `SELECT ke.id FROM knowledge_entries ke JOIN knowledge_chunk kc ON kc.entry_id = ke.id
        WHERE ke.project_id = ? ORDER BY ke.id`, [projectId],
    );
    const chunkRows = await db.allAsync<{ id: number }>(
      `SELECT id FROM knowledge_chunk WHERE project_id = ? ORDER BY id`, [projectId],
    );
    return { entryIds: rows.map((r) => r.id), chunkIds: chunkRows.map((r) => r.id) };
  }
});
