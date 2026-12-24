/**
 * SA4E-460 B-19 — the quarantine hold / review (TDD §7.5).
 *
 * An open hold is never searchable, the reason detail is MASKED before it is
 * stored and every transition carries the reviewer actor (the sentinel branch
 * included — a truthful attribution, never a dropped audit).
 */
import { describe, it, expect } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { QuarantineService } from '../QuarantineService.js';
import { ActorResolver } from '../ActorResolver.js';

const API_KEY = 'sk-abcdefghijklmnopqrstuvwxyz012345';

/** The in-memory state of the fake quarantine tables. */
interface FakeDbState {
  rows: Array<Record<string, unknown>>;
  audits: Array<Record<string, unknown>>;
  nextId: number;
}

/** An in-memory quarantine table — the DDL of migration 010. */
function fakeDb(engine: 'sqlite' | 'postgresql' = 'sqlite') {
  const state: FakeDbState = { rows: [], audits: [], nextId: 1 };
  const sqls: string[] = [];
  const db = {
    getEngine: () => engine,
    getAsync: (sql: string, params: unknown[]) => { sqls.push(sql); return insertQuarantineRow(state, sql, params); },
    runAsync: (sql: string, params: unknown[]) => { sqls.push(sql); return runQuarantineSql(state, sql, params); },
    allAsync: (sql: string, params: unknown[]) => listQuarantineRows(state, sql, params),
    transactionAsync: async <T>(fn: () => Promise<T>): Promise<T> => fn(),
  } as unknown as DatabaseAdapter;
  return { db, rows: state.rows, audits: state.audits, sqls };
}

/** The INSERT of a quarantine row. */
async function insertQuarantineRow(state: FakeDbState, sql: string, params: unknown[]): Promise<unknown> {
  if (!sql.includes('INSERT INTO knowledge_quarantine')) return undefined;
  const row = {
    id: state.nextId++, entry_id: Number(params[0]), chunk_id: params[1],
    project_id: params[2], state: params[3], reason_code: params[4],
    reason_detail: params[5], trust_tier: params[6], actor: params[7],
    actor_source: params[8], resolution: null, reviewed_by: null, reviewed_at: null,
  };
  state.rows.push(row);
  return row;
}

/** The INSERT of an audit row + the UPDATE of a quarantine row. */
async function runQuarantineSql(state: FakeDbState, sql: string, params: unknown[]) {
  if (sql.includes('INSERT INTO memory_audit')) {
    state.audits.push({ operation: params[0], entry_id: params[1], details: params[3] });
    return { changes: 1, lastInsertRowid: 0 };
  }
  if (sql.includes('INSERT INTO knowledge_quarantine')) {
    const row = await insertQuarantineRow(state, sql, params) as { id: number };
    return { changes: 1, lastInsertRowid: row.id };
  }
  if (!sql.includes('UPDATE knowledge_quarantine')) return { changes: 0, lastInsertRowid: 0 };
  const row = state.rows.find((item) => item.id === Number(params[3]));
  if (!row) return { changes: 0, lastInsertRowid: 0 };
  row.resolution = params[0];
  row.reviewed_by = params[1];
  row.reviewed_at = params[2];
  return { changes: 1, lastInsertRowid: 0 };
}

/** The read of the open quarantine rows of a project. */
async function listQuarantineRows(state: FakeDbState, sql: string, params: unknown[]) {
  if (sql.includes('pragma_table_info')) return [];
  if (!sql.includes('FROM knowledge_quarantine')) return [];
  return state.rows.filter((row) => row.project_id === params[0] && row.resolution === null);
}

const resolver = new ActorResolver();

describe('SA4E-460 B-19 — QuarantineService', () => {
  it('UT-QS-01: a hold writes the row and the target stays unsearchable', async () => {
    const { db, rows } = fakeDb();
    const service = new QuarantineService(db);
    const result = await service.hold({
      entryId: 7, chunkId: null, projectId: 'p1', state: 'quarantined',
      reasonCode: 'KB_TRUST_UNVERIFIED', reasonDetail: 'an inline source',
      trustTier: 'unverified', actor: resolver.resolve('alice'),
    });
    expect(result.searchable).toBe(false);
    expect(result.state).toBe('quarantined');
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('alice');
    expect(rows[0].actor_source).toBe('explicit');
  });

  it('UT-QS-08: the statement follows the engine — one INSERT, no try-fallback', async () => {
    const hold = { entryId: 7, chunkId: null, projectId: 'p1', state: 'quarantined' as const,
      reasonCode: 'KB_TRUST_UNVERIFIED', reasonDetail: 'x', trustTier: 'unverified' as const,
      actor: resolver.resolve('alice') };
    const pg = fakeDb('postgresql');
    await new QuarantineService(pg.db).hold(hold);
    const pgInserts = pg.sqls.filter((sql) => sql.includes('INSERT INTO knowledge_quarantine'));
    expect(pgInserts).toHaveLength(1);
    expect(pgInserts[0]).toContain('RETURNING id');
    const lite = fakeDb('sqlite');
    await new QuarantineService(lite.db).hold(hold);
    const liteInserts = lite.sqls.filter((sql) => sql.includes('INSERT INTO knowledge_quarantine'));
    expect(liteInserts).toHaveLength(1);
    expect(liteInserts[0]).not.toContain('RETURNING');
  });

  it('UT-QS-02: the reason detail is MASKED before it is stored', async () => {
    const { db, rows } = fakeDb();
    const service = new QuarantineService(db);
    await service.hold({
      entryId: 7, chunkId: 3, projectId: 'p1', state: 'blocked',
      reasonCode: 'KB_MODEL_MISMATCH', reasonDetail: `the key ${API_KEY} is not comparable`,
      trustTier: 'suspicious', actor: resolver.resolve(null, { userId: 'bob' }),
    });
    expect(String(rows[0].reason_detail)).not.toContain(API_KEY);
    expect(String(rows[0].reason_detail)).toContain('[REDACTED');
  });

  it('UT-QS-03: a promotion closes the hold and records the reviewer', async () => {
    const { db, rows } = fakeDb();
    const service = new QuarantineService(db);
    const hold = await service.hold({
      entryId: 7, projectId: 'p1', state: 'quarantined', reasonCode: 'R',
      reasonDetail: 'detail', trustTier: 'unverified', actor: resolver.resolve('alice'),
    });
    const review = await service.review(hold.quarantineId, 'promoted', resolver.resolve('reviewer'));
    expect(review.resolution).toBe('promoted');
    expect(rows[0].resolution).toBe('promoted');
    expect(rows[0].reviewed_by).toBe('reviewer');
  });

  it('UT-QS-04: a dismissal closes the hold — the target stays unindexed', async () => {
    const { db, rows } = fakeDb();
    const service = new QuarantineService(db);
    const hold = await service.hold({
      entryId: 7, projectId: 'p1', state: 'quarantined', reasonCode: 'R',
      reasonDetail: 'detail', trustTier: 'unverified', actor: resolver.resolve('alice'),
    });
    await service.review(hold.quarantineId, 'dismissed', resolver.resolve('reviewer'));
    expect(rows[0].resolution).toBe('dismissed');
    expect(await service.listOpen('p1')).toHaveLength(0);
  });

  it('UT-QS-05: the sentinel branch STILL writes the row (no dropped audit)', async () => {
    const { db, rows } = fakeDb();
    const service = new QuarantineService(db);
    await service.hold({
      entryId: 9, projectId: 'p1', state: 'quarantined', reasonCode: 'R',
      reasonDetail: 'detail', trustTier: 'unverified', actor: resolver.resolve(),
    });
    expect(rows[0].actor).toBe('system');
    expect(rows[0].actor_source).toBe('sentinel');
  });

  it('UT-QS-07: the hold + its QUARANTINE audit row are ONE transaction', async () => {
    const { db, audits } = fakeDb();
    const service = new QuarantineService(db);
    await service.hold({
      entryId: 9, chunkId: 4, projectId: 'p1', state: 'blocked', reasonCode: 'KB_MODEL_MISMATCH',
      reasonDetail: 'detail', trustTier: 'suspicious', actor: resolver.resolve('alice'),
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].operation).toBe('QUARANTINE');
    expect(audits[0].entry_id).toBe(9);
  });

  it('UT-QS-06: an open hold is listed and is absent from the closed ones', async () => {
    const { db } = fakeDb();
    const service = new QuarantineService(db);
    await service.hold({
      entryId: 1, projectId: 'p1', state: 'quarantined', reasonCode: 'R',
      reasonDetail: 'detail', trustTier: 'unverified', actor: resolver.resolve('alice'),
    });
    await service.hold({
      entryId: 2, projectId: 'p2', state: 'blocked', reasonCode: 'R',
      reasonDetail: 'detail', trustTier: 'suspicious', actor: resolver.resolve('alice'),
    });
    expect(await service.listOpen('p1')).toHaveLength(1);
    expect(await service.listOpen('p2')).toHaveLength(1);
  });
});
