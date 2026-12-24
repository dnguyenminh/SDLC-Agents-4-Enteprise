/**
 * SA4E-460 B-19 — an entry with an OPEN quarantine hold is absent from the
 * BM25 search behind `mem_search` (and reappears when the hold is dismissed
 * as promoted).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { ScopeContext } from '../../models.js';
import { MemoryEngine } from '../../engine/core.js';
import { makeHybridDb, seedProject } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';

const PROJECT = 'proj-hold';
const scope = { projectId: PROJECT, userId: 'tester' } as ScopeContext;

describe('SA4E-460 mem_search does not see a held entry', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;
  beforeEach(async () => {
    db = await makeHybridDb();
    engine = new MemoryEngine(db);
  });
  afterEach(async () => { await db.disconnect(); });

  it('hides the held entry and shows it after the hold is resolved', async () => {
    const seeded = await seedProject(db, PROJECT, [
      { content: 'zebrafish migration plan', summary: 'zebrafish plan' },
      { content: 'zebrafish public notes', summary: 'zebrafish notes' },
    ]);
    const [heldId, openId] = seeded.entryIds;
    const hold = await db.runAsync(
      `INSERT INTO knowledge_quarantine (entry_id, project_id, state, reason_code, reason_detail, trust_tier, actor, actor_source)
       VALUES (?, ?, 'quarantined', 'KB_TRUST_UNVERIFIED', 'x', 'unverified', 'tester', 'explicit')`,
      [heldId, PROJECT],
    );
    const before = (await engine.search('zebrafish', 10, undefined, undefined, scope,
      undefined, { skipPegaDualRead: true })).map((r) => r.entry.id);
    expect(before).toEqual([openId]);
    await db.runAsync(
      `UPDATE knowledge_quarantine SET resolution = 'promoted', reviewed_by = 'rev', reviewed_at = ? WHERE id = ?`,
      [new Date().toISOString(), Number(hold.lastInsertRowid)],
    );
    const after = (await engine.search('zebrafish', 10, undefined, undefined, scope,
      undefined, { skipPegaDualRead: true })).map((r) => r.entry.id).sort();
    expect(after).toEqual([heldId, openId].sort());
  });
});
