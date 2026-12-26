import { describe, expect, it } from 'vitest';
import { applyMigrationV10FkIndexesPg, V10_PG_FK_INDEXES_DDL } from '../migration-v10-fk-indexes-pg.js';
import { ensureEngineV6Pg } from '../../../database/schema-registry/ensure-engine-v6-pg.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

describe('migration-v10-fk-indexes-pg', () => {
  it('defines all 10 idempotent FK-covering CREATE INDEX IF NOT EXISTS statements', async () => {
    expect(V10_PG_FK_INDEXES_DDL).toHaveLength(10);
    for (const ddl of V10_PG_FK_INDEXES_DDL) {
      expect(ddl).toMatch(/^CREATE INDEX IF NOT EXISTS idx_[a-z0-9_]+ ON [a-z0-9_]+ \([a-z0-9_, ]+\)$/);
    }
    const executed: string[] = [];
    await applyMigrationV10FkIndexesPg(async (sql) => { executed.push(sql); });
    expect(executed).toEqual(V10_PG_FK_INDEXES_DDL);
  });

  it('ensureEngineV6Pg runs FK index DDL on connected PostgreSQL and skips SQLite', async () => {
    const pgSql: string[] = [];
    const pgAdapter = {
      getEngine: () => 'postgresql',
      isConnected: () => true,
      execAsync: async (sql: string) => { pgSql.push(sql); },
    } as unknown as DatabaseAdapter;
    await ensureEngineV6Pg(pgAdapter);
    for (const idx of V10_PG_FK_INDEXES_DDL) {
      expect(pgSql).toContain(idx);
    }

    const sqliteSql: string[] = [];
    const sqliteAdapter = {
      getEngine: () => 'sqlite',
      isConnected: () => true,
      execAsync: async (sql: string) => { sqliteSql.push(sql); },
    } as unknown as DatabaseAdapter;
    await ensureEngineV6Pg(sqliteAdapter);
    expect(sqliteSql).toEqual([]);
  });
});
