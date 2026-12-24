/**
 * SA4E-461 tenant isolation — RrfFusionStage re-applies the shared scope
 * filter (buildReadFilter / validateReadAccess) and drops held entries.
 * Two users, ONE project: the vector/graph legs bind only the project, so
 * fusion is the last line of defence for WORKSPACE and SHARED rows.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import type { ScopeContext } from '../../../models.js';
import { RrfFusionStage } from '../RrfFusionStage.js';
import { makeHybridDb, seedProject } from './hybrid-test-fixtures.js';
import type { LegResult } from '../types.js';

const PROJECT = 'proj-scope';
const userA = { projectId: PROJECT, userId: 'user-a' } as ScopeContext;
const userB = { projectId: PROJECT, userId: 'user-b' } as ScopeContext;

/** Insert one entry of a given scope/owner and return its id. */
async function insertEntry(
  db: SqliteAdapter, scope: string, userId: string, project = PROJECT,
): Promise<number> {
  const result = await db.runAsync(
    `INSERT INTO knowledge_entries (content, summary, type, tier, scope, project_id, user_id, tags)
     VALUES (?, ?, 'CONTEXT', 'WORKING', ?, ?, ?, '')`,
    [`${scope} of ${userId}`, `${scope}-${userId}`, scope, project, userId],
  );
  return Number(result.lastInsertRowid);
}

describe('SA4E-461 UT — RrfFusionStage tenant isolation', () => {
  let db: SqliteAdapter;
  let stage: RrfFusionStage;
  beforeEach(async () => {
    db = await makeHybridDb();
    stage = new RrfFusionStage(db);
  });
  afterEach(async () => { await db.disconnect(); });

  const legsFor = (ids: number[]): LegResult[] => [
    { leg: 'vector', rankedEntryIds: ids }, { leg: 'graph', rankedEntryIds: ids },
  ];

  it("another user's WORKSPACE entry from the vector/graph legs is dropped", async () => {
    const mineId = await insertEntry(db, 'WORKSPACE', 'user-a');
    const theirsId = await insertEntry(db, 'WORKSPACE', 'user-b');
    const projectId = await insertEntry(db, 'PROJECT', 'user-b');
    const { ranked } = await stage.fuse(legsFor([theirsId, mineId, projectId]), userA);
    const got = ranked.map((r) => r.entry.id).sort();
    expect(got).toEqual([mineId, projectId].sort());
    const asB = await stage.fuse(legsFor([theirsId, mineId, projectId]), userB);
    expect(asB.ranked.map((r) => r.entry.id).sort()).toEqual([theirsId, projectId].sort());
  });

  it('a SHARED entry without a grant for the project is dropped, with a grant it stays', async () => {
    const sharedId = await insertEntry(db, 'SHARED', 'user-b', 'other-proj');
    const none = await stage.fuse(legsFor([sharedId]), userA);
    expect(none.ranked).toHaveLength(0);
    await db.runAsync('INSERT INTO kb_shared_grants (project_id) VALUES (?)', [PROJECT]);
    const granted = await stage.fuse(legsFor([sharedId]), userA);
    expect(granted.ranked.map((r) => r.entry.id)).toEqual([sharedId]);
  });

  it('another project PROJECT entry is dropped', async () => {
    const foreign = await insertEntry(db, 'PROJECT', 'user-b', 'other-proj');
    expect((await stage.fuse(legsFor([foreign]), userA)).ranked).toHaveLength(0);
  });

  it('a scope without a project context fails closed', async () => {
    const own = await insertEntry(db, 'PROJECT', 'user-a');
    const empty = { projectId: '', userId: 'user-a' } as ScopeContext;
    expect((await stage.fuse(legsFor([own]), empty)).ranked).toHaveLength(0);
  });

  it('an entry with an OPEN quarantine hold is dropped; a resolved hold is searchable again', async () => {
    const seeded = await seedProject(db, PROJECT, [{ content: 'held topic', summary: 'held' }]);
    const entryId = seeded.entryIds[0];
    const hold = await db.runAsync(
      `INSERT INTO knowledge_quarantine (entry_id, project_id, state, reason_code, reason_detail, trust_tier, actor, actor_source)
       VALUES (?, ?, 'quarantined', 'KB_TRUST_UNVERIFIED', 'x', 'unverified', 'tester', 'explicit')`,
      [entryId, PROJECT],
    );
    expect((await stage.fuse(legsFor([entryId]), userA)).ranked).toHaveLength(0);
    await db.runAsync(
      `UPDATE knowledge_quarantine SET resolution = 'promoted', reviewed_by = 'rev', reviewed_at = ? WHERE id = ?`,
      [new Date().toISOString(), Number(hold.lastInsertRowid)],
    );
    expect((await stage.fuse(legsFor([entryId]), userA)).ranked).toHaveLength(1);
  });
});
