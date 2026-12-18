/**
 * SA4E-460 B-22 — the actor-attributed audit (TDD §7.3).
 *
 * ONE row per operation, the attribution is written with it, the details
 * carry NO content and a failing audit ROLLS BACK the state change.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { GovernedAuditWriter, redactDetails } from '../GovernedAuditWriter.js';
import { ActorResolver } from '../ActorResolver.js';

const resolver = new ActorResolver();

/**
 * A REAL SQLite adapter with a REAL transaction.
 *
 * The shipped `transactionAsync` of the SQLite adapters is a no-op wrapper
 * (the SQLite driver is sync) ⇒ the rollback contract is exercised here on
 * the real database with an explicit BEGIN / COMMIT / ROLLBACK.
 */
function realTxAdapter(db: SqliteAdapter): DatabaseAdapter {
  return {
    getEngine: () => 'sqlite',
    runAsync: async (sql: string, params?: unknown[]) => db.run(sql, params),
    getAsync: async <T>(sql: string, params?: unknown[]) => db.get<T>(sql, params),
    allAsync: async <T>(sql: string, params?: unknown[]) => db.all<T>(sql, params),
    execAsync: async (sql: string) => { db.exec(sql); },
    transactionAsync: async <T>(fn: () => Promise<T>): Promise<T> => {
      db.exec('BEGIN');
      try {
        const result = await fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as DatabaseAdapter;
}

/** The B-22 attribution columns of migration 010. */
const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];

const AUDIT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS memory_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    operation TEXT NOT NULL,
    entry_id INTEGER,
    session_id TEXT,
    agent_name TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

describe('SA4E-460 B-22 — GovernedAuditWriter', () => {
  let db: SqliteAdapter;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(AUDIT_SCHEMA);
    for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
    adapter = realTxAdapter(db);
  });

  it('UT-AUD-01: ONE row per operation — with the actor, the source and the project', async () => {
    const writer = new GovernedAuditWriter(adapter);
    await writer.write({
      operation: 'INGEST', projectId: 'p1', scope: 'PROJECT', entryId: 7,
      actor: resolver.resolve('alice'), sessionId: 'sess-1',
    });
    const rows = await db.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit');
    expect(rows).toHaveLength(1);
    expect(rows[0].operation).toBe('INGEST');
    expect(rows[0].actor).toBe('alice');
    expect(rows[0].actor_source).toBe('explicit');
    expect(rows[0].project_id).toBe('p1');
    expect(rows[0].entry_id).toBe(7);
    expect(rows[0].session_id).toBe('sess-1');
  });

  it('UT-AUD-02: the sentinel branch STILL writes its row', async () => {
    const writer = new GovernedAuditWriter(adapter);
    await writer.write({
      operation: 'SEARCH', projectId: 'p1', scope: 'PROJECT', actor: resolver.resolve(),
    });
    const rows = await db.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit');
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('system');
    expect(rows[0].actor_source).toBe('sentinel');
  });

  it('UT-AUD-03: the details carry NO content — only counts, flags and codes', async () => {
    const writer = new GovernedAuditWriter(adapter);
    await writer.write({
      operation: 'INGEST', projectId: 'p1', scope: 'PROJECT', entryId: 7,
      actor: resolver.resolve('alice'),
      details: { chunks: 3, masked: true, reason_code: 'KB_MODEL_MISMATCH', body: 'the secret body' },
    });
    const rows = await db.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit');
    const details = String(rows[0].details);
    expect(details).toContain('"chunks":3');
    expect(details).toContain('KB_MODEL_MISMATCH');
    expect(details).not.toContain('the secret body');
  });

  it('UT-AUD-04: the chunk id travels in the details (never instead of the entry)', () => {
    const details = redactDetails({ chunks: 2 }, 42);
    expect(details).toContain('"chunk_id":42');
  });

  it('UT-AUD-05: a failing audit ROLLS BACK the state change', async () => {
    const writer = new GovernedAuditWriter(adapter);
    await expect(writer.writeInTransaction({
      operation: 'INGEST', projectId: 'p1', scope: 'PROJECT', entryId: 7,
      actor: resolver.resolve('alice'),
    }, async () => {
      await adapter.runAsync(
        `INSERT INTO memory_audit (operation, entry_id) VALUES (?, ?)`, ['STATE_CHANGE', 7],
      );
      throw new Error('the audit failed');
    })).rejects.toThrow('the audit failed');
    const rows = await db.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit');
    expect(rows).toHaveLength(0);
  });

  it('UT-AUD-06: the state change + its audit row are ONE transaction', async () => {
    const writer = new GovernedAuditWriter(adapter);
    await writer.writeInTransaction({
      operation: 'QUARANTINE', projectId: 'p1', scope: 'PROJECT', entryId: 7,
      actor: resolver.resolve('alice'), details: { reason_code: 'KB_TRUST_UNVERIFIED' },
    }, async () => {
      await adapter.runAsync(`INSERT INTO memory_audit (operation, entry_id) VALUES (?, ?)`, ['STATE_CHANGE', 7]);
    });
    const rows = await db.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.operation)).toContain('QUARANTINE');
  });
});
