/**
 * SA4E-479 — boot DDL auto-migrate (`AUTO_MIGRATE_DDL`, opt-in).
 * Proves: flag OFF = zero write; flag ON = idempotent CREATE-only DDL (never ALTER /
 * backfill / re-embed); repeat runs are no-ops; failures are loud, never swallowed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type pino from 'pino';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import { MEMORY_SCHEMA } from '../../../../schema/index.js';
import { buildCanonicalVersion10Statements } from '../../../010-add-knowledge-chunk-ddl.js';
import {
  AUTO_MIGRATE_DDL_ENV, bootDdlCandidates, idempotentDdlOnly, isAutoMigrateDdlEnabled, runAutoMigrateDdl,
} from '../AutoMigrateDdl.js';

interface FakeLogger { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; }
const fakeLogger = (): FakeLogger => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const asLogger = (l: FakeLogger): pino.Logger => l as unknown as pino.Logger;

const OFF: NodeJS.ProcessEnv = {};
const ON: NodeJS.ProcessEnv = { [AUTO_MIGRATE_DDL_ENV]: 'true' };

async function bareDb(): Promise<SqliteAdapter> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  db.exec(MEMORY_SCHEMA);
  return db;
}

async function countRows(db: SqliteAdapter, table: string): Promise<number> {
  const rows = await db.allAsync<{ c: number | string }>(`SELECT COUNT(*) AS c FROM ${table}`);
  return Number(rows[0]?.c ?? 0);
}

describe('isAutoMigrateDdlEnabled — strict opt-in parsing', () => {
  it('is OFF by default and for every non-truthy value', () => {
    expect(isAutoMigrateDdlEnabled(OFF)).toBe(false);
    for (const value of ['false', '0', '', 'no', 'TRUE-ish', 'on', '2']) {
      expect(isAutoMigrateDdlEnabled({ [AUTO_MIGRATE_DDL_ENV]: value }), value).toBe(false);
    }
  });

  it('is ON only for true / 1 / yes (case-insensitive, trimmed)', () => {
    for (const value of ['true', 'TRUE', ' true ', '1', 'yes', 'Yes']) {
      expect(isAutoMigrateDdlEnabled({ [AUTO_MIGRATE_DDL_ENV]: value }), value).toBe(true);
    }
  });
});

describe('idempotentDdlOnly — the DDL-only filter', () => {
  it('keeps CREATE TABLE/INDEX IF NOT EXISTS and drops ALTER/UPDATE/INSERT/DELETE/DROP', () => {
    const kept = idempotentDdlOnly([
      'CREATE TABLE IF NOT EXISTS t_x (id INTEGER PRIMARY KEY)',
      'CREATE INDEX IF NOT EXISTS idx_t_x ON t_x(id)',
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_t_x ON t_x(id)',
      'ALTER TABLE t_x ADD COLUMN project_id TEXT',
      'UPDATE t_x SET project_id = 1',
      'INSERT INTO t_x VALUES (1)',
      'DELETE FROM t_x',
      'DROP TABLE t_x',
      'CREATE EXTENSION IF NOT EXISTS vector',
    ]);
    expect(kept.map((s) => s.name)).toEqual(['t_x', 'idx_t_x', 'uq_t_x']);
    expect(kept.map((s) => s.kind)).toEqual(['table', 'index', 'index']);
  });

  it('the canonical 010/020/022 lists yield ONLY idempotent DDL (no backfill survives)', () => {
    const candidates = bootDdlCandidates('sqlite');
    expect(candidates.length).toBeGreaterThan(0);
    for (const statement of candidates) {
      // Lead keyword is CREATE ... IF NOT EXISTS (whole-text bans would false-positive
      // on benign DDL text such as `ON DELETE CASCADE` or `WHERE needs_reindex = 1`).
      expect(statement.sql.trimStart()).toMatch(/^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS/i);
      expect(statement.sql.trimStart()).not.toMatch(/^(ALTER|UPDATE|INSERT|DELETE|DROP|CREATE\s+EXTENSION)\b/i);
    }
  });

  it('really drops the 010 ALTER + backfill statements (they DO exist upstream)', () => {
    const canonical = buildCanonicalVersion10Statements('sqlite');
    expect(canonical.some((s) => /^\s*ALTER\b/i.test(s))).toBe(true);
    expect(canonical.some((s) => /^\s*UPDATE\b/i.test(s))).toBe(true);
    const kept = idempotentDdlOnly(canonical);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((s) => /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS/i.test(s.sql))).toBe(true);
  });

  it('includes console + chunk + generation objects but EXCLUDES the ALTER-dependent 020 index', () => {
    const names = bootDdlCandidates('postgresql').map((s) => s.name);
    expect(names).toContain('migration_jobs');
    expect(names).toContain('migration_backups');
    expect(names).toContain('knowledge_chunk_vector');
    expect(names).toContain('generation_citations');
    // idx_kcv_project_id indexes a column added by a non-idempotent ALTER — it must
    // never be a boot candidate (it would fail on every start).
    expect(names).not.toContain('idx_kcv_project_id');
  });
});

describe('runAutoMigrateDdl — flag OFF is a zero-write no-op', () => {
  it('issues NO statement, reports the skip and logs it', async () => {
    const db = await bareDb();
    const exec = vi.spyOn(db, 'execAsync');
    const logger = fakeLogger();
    const result = await runAutoMigrateDdl(db, asLogger(logger), OFF);

    expect(result.enabled).toBe(false);
    expect(result.applied).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(result.candidateCount).toBe(0);
    expect(exec).not.toHaveBeenCalled();
    expect(logger.info.mock.calls.join(' ')).toMatch(/AUTO_MIGRATE_DDL is off/);
    expect(await countRows(db, 'knowledge_entries')).toBe(0);
  });
});

describe('runAutoMigrateDdl — flag ON applies idempotent DDL only', () => {
  let db: SqliteAdapter;
  let executed: string[];

  beforeEach(async () => {
    db = await bareDb();
    executed = [];
    vi.spyOn(db, 'execAsync').mockImplementation(async (sql: string) => {
      executed.push(sql);
      db.exec(sql);
    });
  });

  it('creates the missing console + chunk + generation objects, CREATE-only', async () => {
    const result = await runAutoMigrateDdl(db, asLogger(fakeLogger()), ON);

    expect(result.enabled).toBe(true);
    for (const name of ['migration_jobs', 'migration_backups', 'knowledge_chunk', 'knowledge_chunk_vector', 'kb_schema_ledger']) {
      expect(result.applied, name).toContain(name);
    }
    expect(executed.length).toBe(result.applied.length);
    for (const sql of executed) {
      expect(sql).toMatch(/^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS/i);
      // Lead keyword only — `ON DELETE CASCADE` / `WHERE needs_reindex = 1` are benign DDL text.
      expect(sql.trimStart()).not.toMatch(/^(ALTER|UPDATE|INSERT|DELETE|DROP|BEGIN|COMMIT)\b/i);
    }
  });

  it('never writes a data row (no backfill, no re-embed)', async () => {
    await runAutoMigrateDdl(db, asLogger(fakeLogger()), ON);
    // The real proof: the created tables hold ZERO rows, and every statement is a CREATE.
    expect(await countRows(db, 'knowledge_chunk_vector')).toBe(0);
    expect(await countRows(db, 'knowledge_chunk')).toBe(0);
    expect(await countRows(db, 'generation_citations')).toBe(0);
    expect(executed.every((s) => /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS/i.test(s))).toBe(true);
  });

  it('a second run is a pure no-op (idempotent)', async () => {
    const first = await runAutoMigrateDdl(db, asLogger(fakeLogger()), ON);
    executed = [];
    const second = await runAutoMigrateDdl(db, asLogger(fakeLogger()), ON);

    expect(first.applied.length).toBeGreaterThan(0);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(first.applied);
    expect(executed).toEqual([]);
  });

  it('reports a failing statement LOUDLY (never swallowed) and keeps going', async () => {
    const logger = fakeLogger();
    vi.spyOn(db, 'execAsync').mockImplementation(async (sql: string) => {
      if (/knowledge_quarantine/i.test(sql)) throw new Error('permission denied');
      db.exec(sql);
    });
    const result = await runAutoMigrateDdl(db, asLogger(logger), ON);

    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].name).toBe('knowledge_quarantine');
    expect(result.failed[0].message).toContain('permission denied');
    expect(result.applied).toContain('knowledge_chunk');
    expect(logger.error.mock.calls.join(' ')).toMatch(/boot auto-migrate DDL failed/);
  });
});
