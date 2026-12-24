/**
 * SA4E-460 — chunk row insert follows the engine (no try-fallback inside the
 * ingest transaction: a failed statement would abort a PostgreSQL transaction).
 */
import { describe, it, expect } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import type { ChunkDraft } from '../ChunkMetadata.js';
import { insertChunkRows } from '../chunk-persistence.js';

const draft = {
  body: 'masked body',
  metadata: {
    sourceFilePath: 'a.md', page: null, headingPath: '', chunkIndex: 0, tokenCount: 3,
    contentHash: 'h', type: 'DOCUMENT', tier: 'PROJECT', scope: 'PROJECT', projectId: 'p1',
    actor: { actor: 'alice', actorSource: 'explicit' }, trustTier: 'trusted',
  },
} as unknown as ChunkDraft;

/** A stub adapter that records every statement. */
function stub(engine: 'sqlite' | 'postgresql') {
  const sqls: string[] = [];
  const db = {
    getEngine: () => engine,
    getAsync: async (sql: string) => { sqls.push(sql); return { id: 42 }; },
    runAsync: async (sql: string) => { sqls.push(sql); return { changes: 1, lastInsertRowid: 7 }; },
  } as unknown as DatabaseAdapter;
  return { db, sqls };
}

describe('chunk-persistence engine branch', () => {
  it('PostgreSQL: one INSERT ... RETURNING id, no second statement', async () => {
    const { db, sqls } = stub('postgresql');
    const ids = await insertChunkRows(db, [draft], 1, 'none');
    expect(ids).toEqual([42]);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toContain('RETURNING id');
    expect(sqls[0]).toContain('TRUE');
  });

  it('SQLite: one plain INSERT, id from lastInsertRowid', async () => {
    const { db, sqls } = stub('sqlite');
    const ids = await insertChunkRows(db, [draft], 1, 'none');
    expect(ids).toEqual([7]);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).not.toContain('RETURNING');
  });

  it('a failing statement propagates (no silent retry)', async () => {
    const db = {
      getEngine: () => 'postgresql',
      getAsync: async () => { throw new Error('boom'); },
      runAsync: async () => { throw new Error('must not be called'); },
    } as unknown as DatabaseAdapter;
    await expect(insertChunkRows(db, [draft], 1, 'none')).rejects.toThrow('boom');
  });
});
