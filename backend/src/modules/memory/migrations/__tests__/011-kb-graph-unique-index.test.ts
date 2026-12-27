/**
 * SA4E-471 — migration 011 on SQLite: chunk columns added, duplicates removed (lowest id kept),
 * unique index created, and a second run is a no-op (migrate-twice).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { applyKbGraphMigration011, KB_GRAPH_UNIQUE_INDEX } from '../011-kb-graph-unique-index.js';
import { isControlledMigration } from '../controlled-migrations.js';
/** The pre-SA4E-471 table (no chunk columns, no unique key). */
const LEGACY = `CREATE TABLE knowledge_graph_edges (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL, relation TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0, metadata TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')))`;
describe('SA4E-471 migration 011 (SQLite)', () => {
  let db: SqliteAdapter;
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(LEGACY);
    for (const [s, t, r] of [[1, 2, 'reference'], [1, 2, 'reference'], [1, 3, 'DISCUSSES']] as const) {
      await db.runAsync('INSERT INTO knowledge_graph_edges (source_id, target_id, relation) VALUES (?, ?, ?)', [s, t, r]);
    }
  });
  afterEach(async () => { await db.disconnect(); });
  it('is controlled-only (never run by the boot path)', () => {
    expect(isControlledMigration(11)).toBe(true);
  });
  it('adds the chunk columns, removes duplicates and creates the unique index', async () => {
    const res = await applyKbGraphMigration011(db);
    expect(res.columnsAdded).toEqual(['source_chunk_id', 'target_chunk_id']);
    expect(res.duplicatesRemoved).toBe(1);
    expect(res.uniqueIndexReady).toBe(true);
    const ids = await db.allAsync<{ id: number }>('SELECT id FROM knowledge_graph_edges ORDER BY id');
    expect(ids.map((r) => r.id)).toEqual([1, 3]);
    await expect(db.runAsync('INSERT INTO knowledge_graph_edges (source_id, target_id, relation) VALUES (1, 2, ?)', ['reference'])).rejects.toThrow();
  });
  it('migrate-twice: the second run changes nothing', async () => {
    await applyKbGraphMigration011(db);
    const second = await applyKbGraphMigration011(db);
    expect(second).toEqual({ columnsAdded: [], duplicatesRemoved: 0, uniqueIndexReady: true });
    const idx = await db.getAsync<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE name = ?", [KB_GRAPH_UNIQUE_INDEX]);
    expect(Number(idx?.cnt)).toBe(1);
  });
});
