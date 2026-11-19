/**
 * SA4E-411 (DEFECT-01a) — Startup migration wiring verification (PG + SQLite).
 *
 * Verifies:
 *  1. PostgreSQL startup (ensurePostgresSchema + ensureEngineV6Pg) runs V6/V7/V8
 *     idempotently (2x consecutive runs pass) with 100% PG-valid DDL (no SQLite-isms).
 *  2. SQLite startup (ensureEngineIndexSchema + runMigrations) runs V6/V7/V8
 *     idempotently on both fresh and legacy-v5 DBs without touching legacy tables.
 */
import { describe, it, expect, vi } from 'vitest';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { ensurePostgresSchema } from '../../../database/schema-registry/ensure-postgres-schema.js';
import { ensureEngineV6Pg } from '../../../database/schema-registry/ensure-engine-v6-pg.js';
import { ensureEngineIndexSchema } from '../../../database/schema-registry/ensure-engine-schema.js';
import { V6_TABLES_PG } from '../migration-v6-pg.js';
import { V6_TABLES } from '../migration-v6.js';
import { runMigrations } from '../migrations.js';

function makeMockPgAdapter(): { adapter: DatabaseAdapter; sqls: string[] } {
  const sqls: string[] = [];
  const execAsync = vi.fn(async (sql: string) => { sqls.push(sql); });
  const runAsync = vi.fn(async (sql: string) => { sqls.push(sql); return { changes: 0, lastInsertRowid: 0 }; });
  const adapter = {
    getEngine: () => 'postgresql',
    isConnected: () => true,
    execAsync,
    runAsync,
  } as unknown as DatabaseAdapter;
  return { adapter, sqls };
}

describe('DEFECT-01a: PostgreSQL V6/V7/V8 startup wiring', () => {
  it('ensurePostgresSchema executes all V6 + V7/V8 PG DDL idempotently (2x runs)', async () => {
    const { adapter, sqls } = makeMockPgAdapter();
    await ensurePostgresSchema(adapter);
    const firstPassCount = sqls.length;
    await ensurePostgresSchema(adapter);
    expect(sqls.length).toBe(firstPassCount * 2);

    const combined = sqls.join('\n');
    for (const table of V6_TABLES_PG) {
      expect(combined, `missing PG table ${table}`).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(combined).toContain('CREATE TABLE IF NOT EXISTS staged_patch');
    expect(combined).toContain('ADD COLUMN IF NOT EXISTS run_seq INTEGER');
    expect(combined).toContain('ALTER TABLE code_chunk ALTER COLUMN sfr_id DROP NOT NULL');
    expect(combined).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_16k_aevent_run_seq');
    expect(combined).toContain('trg_16k_aevent_run_seq');
    expect(combined).toContain('trg_16k_staged_patch_immutable');
  });

  it('PG V6/V7/V8 DDL contains zero SQLite-only syntax and uses IF NOT EXISTS / DO $$ guards', async () => {
    const { adapter, sqls } = makeMockPgAdapter();
    await ensureEngineV6Pg(adapter);
    expect(sqls.length).toBeGreaterThan(V6_TABLES_PG.length);
    for (const sql of sqls) {
      expect(sql).not.toMatch(/\bAUTOINCREMENT\b/i);
      expect(sql).not.toMatch(/datetime\('now'\)/i);
      expect(sql).not.toMatch(/\bPRAGMA\b/i);
      expect(sql).not.toMatch(/\bBLOB\b/);
    }
  });

  it('ensureEngineV6Pg is a no-op for non-PG or disconnected adapters', async () => {
    const execAsync = vi.fn();
    await ensureEngineV6Pg({ getEngine: () => 'sqlite', isConnected: () => true, execAsync } as unknown as DatabaseAdapter);
    await ensureEngineV6Pg({ getEngine: () => 'postgresql', isConnected: () => false, execAsync } as unknown as DatabaseAdapter);
    expect(execAsync).not.toHaveBeenCalled();
  });
});

describe('DEFECT-01a: SQLite V6/V7/V8 startup wiring', () => {
  it('ensureEngineIndexSchema creates all V6/V7/V8 tables and is idempotent on 2x runs', async () => {
    const db = new SqliteAdapter(':memory:');
    await db.connect();
    try {
      await ensureEngineIndexSchema(db as unknown as DatabaseAdapter);
      await expect(ensureEngineIndexSchema(db as unknown as DatabaseAdapter)).resolves.toBeUndefined();

      for (const table of [...V6_TABLES, 'staged_patch']) {
        const cols = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
        expect(cols.length, `SQLite table ${table} missing`).toBeGreaterThan(0);
      }
      const eventCols = db.all<{ name: string }>(`PRAGMA table_info(agent_event)`).map((c) => c.name);
      expect(eventCols).toContain('run_seq');
      expect(db.get<{ v: number }>(`SELECT MAX(version) AS v FROM schema_version`)?.v).toBe(8);
    } finally {
      await db.disconnect();
    }
  });

  it('preserves legacy v5 tables and rows when upgrading to V6/V7/V8', async () => {
    const db = new SqliteAdapter(':memory:');
    await db.connect();
    try {
      db.exec(`
        CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
        INSERT INTO schema_version (version) VALUES (5);
        CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, path TEXT NOT NULL,
          relative_path TEXT NOT NULL, language TEXT NOT NULL, module TEXT, content_hash TEXT NOT NULL,
          size_bytes INTEGER NOT NULL, last_indexed TEXT NOT NULL DEFAULT (datetime('now')), line_count INTEGER NOT NULL DEFAULT 0);
        INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes)
          VALUES ('p1', '/w/a.ts', 'a.ts', 'ts', 'h1', 10);
      `);
      await runMigrations(db as any, 'p1');
      await runMigrations(db as any, 'p1');

      expect(db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM files`)?.c).toBe(1);
      expect(db.get<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name='chat_session'`)?.name).toBe('chat_session');
      expect(db.get<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name='staged_patch'`)?.name).toBe('staged_patch');
    } finally {
      await db.disconnect();
    }
  });
});
