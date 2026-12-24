/**
 * SA4E-460 UT — the controlled-only migration registry (C2 / TDD §4.6).
 *
 * Versions 9 and 10 are owned by the controlled CLI path: the legacy `run()`
 * (and therefore the boot path) can NEVER invoke them.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../task-queue/SqliteDbAdapter.js';
import {
  CONTROLLED_MIGRATIONS, MigrationRunner, REGISTERED_MIGRATIONS,
  getControlledMigration, isControlledMigration, listControlledMigrationVersions,
} from '../MigrationRunner.js';

describe('SA4E-460 UT — the controlled-only registry (C2)', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, summary TEXT NOT NULL,
        type TEXT NOT NULL, tier TEXT NOT NULL DEFAULT 'WORKING', scope TEXT NOT NULL DEFAULT 'USER',
        user_id TEXT DEFAULT NULL, project_id TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  });

  afterEach(async () => { await db.disconnect(); });

  it('UT-MRC-01: the controlled registry owns versions 9, 10, 11 (SA4E-471) and 22', () => {
    expect(listControlledMigrationVersions()).toEqual([9, 10, 11, 22]);
    expect(CONTROLLED_MIGRATIONS.map((migration) => migration.name)).toEqual([
      'pending_task_backlog', 'add_knowledge_chunk', 'kb_graph_unique_index_and_chunk_cols', 'generation_tables',
    ]);
  });

  it('UT-MRC-02: the legacy run() applies ONLY the boot-safe migrations', () => {
    const result = new MigrationRunner(new SqliteDbAdapter(db as any)).run();
    expect(result.total).toBe(2);
    expect(REGISTERED_MIGRATIONS.map((migration) => migration.version)).toEqual([1, 2]);
  });

  it('UT-MRC-03: the legacy run() NEVER creates the controlled chunk schema', async () => {
    new MigrationRunner(new SqliteDbAdapter(db as any)).run();
    const tables = await db.getTableNames();
    expect(tables).not.toContain('kb_schema_ledger');
    expect(tables).not.toContain('knowledge_chunk');
    expect(tables).not.toContain('knowledge_chunk_vector');
    expect(tables).not.toContain('knowledge_quarantine');
  });

  it('UT-MRC-04: version 10 is controlled-only and owned by SA4E-460', () => {
    expect(isControlledMigration(10)).toBe(true);
    expect(isControlledMigration(9)).toBe(true);
    expect(isControlledMigration(1)).toBe(false);
    expect(getControlledMigration(10)?.owner).toBe('SA4E-460');
    expect(getControlledMigration(3)).toBeUndefined();
  });
});
