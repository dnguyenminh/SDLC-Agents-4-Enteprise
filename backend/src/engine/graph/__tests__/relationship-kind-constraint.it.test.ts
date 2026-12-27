/**
 * SA4E-454 — Integration tests against a REAL SQLite database.
 *
 * 1. A freshly-migrated DB accepts a relationship of EVERY kind the type
 *    declares (all 12, including references / dml / soql / trigger-on / wire /
 *    apex-import) — the bug that aborted the full-index run.
 * 2. An EXISTING DB carrying the OLD 6-value CHECK is upgraded to the new
 *    contract by the migration/ensure path (rebuild pattern) without losing
 *    rows or indexes.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteWasmAdapter } from '../../../database/adapters/wasm/SqliteWasmAdapter.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { SCHEMA_V1 } from '../../db/schema.js';
import { runMigrations } from '../../db/migrations.js';
import { runGraphMigrations } from '../migrator.js';
import { RELATIONSHIP_KINDS, hasCanonicalRelationshipKindCheck } from '../relationship-kinds.js';
import { ensureRelationshipKindConstraint } from '../../db/ensure-relationship-kind.js';

/** OLD (pre-SA4E-454) relationships DDL — the shape that broke the indexer. */
const OLD_RELATIONSHIPS_DDL = `
CREATE TABLE relationships (
    id INTEGER PRIMARY KEY,
    source_symbol_id INTEGER NOT NULL,
    target_symbol TEXT NOT NULL,
    target_symbol_id INTEGER,
    kind TEXT NOT NULL CHECK(kind IN ('calls','imports','inherits','implements','uses','decorates')),
    file_path TEXT NOT NULL,
    line INTEGER NOT NULL,
    metadata TEXT, project_id TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (source_symbol_id) REFERENCES symbols(id) ON DELETE CASCADE,
    FOREIGN KEY (target_symbol_id) REFERENCES symbols(id) ON DELETE SET NULL
)`;

const INSERT_REL = `INSERT INTO relationships
  (project_id, source_symbol_id, target_symbol, target_symbol_id, kind, file_path, line, metadata)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

async function createDb(): Promise<SqliteWasmAdapter> {
  const db = new SqliteWasmAdapter(':memory:');
  await db.connect();
  return db;
}

async function seedSymbol(db: DatabaseAdapter): Promise<number> {
  const file = await db.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes)
     VALUES ('p1', '/rules/a.pega', 'rules/a.pega', 'pega', 'h1', 10)`,
  );
  const symbol = await db.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line)
     VALUES ('p1', ?, 'RuleA', 'pega-rule', '', 1, 1)`,
    [file.lastInsertRowid],
  );
  return symbol.lastInsertRowid as number;
}

describe('SA4E-454: relationships.kind constraint (real SQLite)', () => {
  let db: SqliteWasmAdapter;
  beforeEach(async () => { db = await createDb(); });
  afterEach(async () => { await db.disconnect(); });

  it('accepts a relationship of every kind the type declares on a fresh DB', async () => {
    await runMigrations(db as unknown as DatabaseAdapter, 'p1');
    await runGraphMigrations(db as unknown as DatabaseAdapter);
    const symbolId = await seedSymbol(db);

    for (const kind of RELATIONSHIP_KINDS) {
      await expect(db.runAsync(INSERT_REL, [
        'p1', symbolId, 'target', null, kind, 'rules/a.pega', 1, null,
      ])).resolves.toBeDefined();
    }
    const rows = await db.allAsync<{ kind: string }>('SELECT kind FROM relationships ORDER BY id');
    expect(rows.map((r) => r.kind)).toEqual([...RELATIONSHIP_KINDS]);
  });

  it('upgrades an OLD 6-value CHECK table and keeps its rows and indexes', async () => {
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(OLD_RELATIONSHIPS_DDL);
    await db.execAsync('CREATE INDEX idx_rel_source_kind ON relationships(source_symbol_id, kind)');
    await db.execAsync('CREATE INDEX idx_rel_file ON relationships(file_path)');
    const symbolId = await seedSymbol(db);
    await db.runAsync(INSERT_REL, ['p1', symbolId, 'old-target', null, 'calls', 'rules/a.pega', 1, null]);

    expect(await ensureRelationshipKindConstraint(db)).toBe(true);

    const rows = await db.allAsync<{ kind: string }>('SELECT kind FROM relationships');
    expect(rows.map((r) => r.kind)).toEqual(['calls']);
    const indexes = await db.allAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='relationships'`,
    );
    expect(indexes.map((i) => i.name)).toEqual(expect.arrayContaining(['idx_rel_source_kind', 'idx_rel_file']));
    await expect(db.runAsync(INSERT_REL, [
      'p1', symbolId, 'new-target', null, 'references', 'rules/a.pega', 2, null,
    ])).resolves.toBeDefined();
  });

  it('upgrades an OLD 6-value CHECK table through the full migration path', async () => {
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(OLD_RELATIONSHIPS_DDL);
    const symbolId = await seedSymbol(db);
    await db.runAsync(INSERT_REL, ['p1', symbolId, 'old-target', null, 'calls', 'rules/a.pega', 1, null]);

    await runMigrations(db as unknown as DatabaseAdapter, 'p1');

    const rows = await db.allAsync<{ kind: string }>('SELECT kind FROM relationships');
    expect(rows.map((r) => r.kind)).toEqual(['calls']);
    await expect(db.runAsync(INSERT_REL, [
      'p1', symbolId, 'new-target', null, 'references', 'rules/a.pega', 2, null,
    ])).resolves.toBeDefined();
  });

  it('is idempotent — a second ensure does not rebuild again', async () => {
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(OLD_RELATIONSHIPS_DDL);
    expect(await ensureRelationshipKindConstraint(db)).toBe(true);
    expect(await ensureRelationshipKindConstraint(db)).toBe(false);
  });

  it('keeps the FK clauses and the canonical CHECK after the rebuild', async () => {
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(OLD_RELATIONSHIPS_DDL);
    await ensureRelationshipKindConstraint(db);

    const row = await db.getAsync<{ sql: string | null }>(
      `SELECT sql FROM sqlite_master WHERE type='table' AND name='relationships'`,
    );
    const ddl = row?.sql ?? '';
    expect(ddl).toContain('FOREIGN KEY (source_symbol_id) REFERENCES symbols(id)');
    expect(ddl).toContain('FOREIGN KEY (target_symbol_id) REFERENCES symbols(id)');
    expect(hasCanonicalRelationshipKindCheck(ddl)).toBe(true);
  });

  it('rebuilds a legacy table that contains orphaned edges without losing them', async () => {
    await db.execAsync(SCHEMA_V1);
    await db.execAsync(OLD_RELATIONSHIPS_DDL);
    // Legacy DB written while FK enforcement was off → orphan edge.
    await db.execAsync('PRAGMA foreign_keys = OFF');
    await db.runAsync(INSERT_REL, ['p1', 9999, 'orphan-target', null, 'calls', 'rules/a.pega', 1, null]);
    await db.execAsync('PRAGMA foreign_keys = ON');

    expect(await ensureRelationshipKindConstraint(db)).toBe(true);

    const rows = await db.allAsync<{ target_symbol: string }>('SELECT target_symbol FROM relationships');
    expect(rows.map((r) => r.target_symbol)).toEqual(['orphan-target']);
  });
});
