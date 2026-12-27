/**
 * SA4E-468 B.6/B.7 — the corpus metrics (entries by type, searchable ratio, vector count).
 * REAL SQL against an in-memory SQLite.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../SqliteDbAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { collectCorpusMetrics } from '../corpus-metrics.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';

let db: SqliteAdapter;
let adapter: DatabaseAdapter;

async function entry(id: number, type: string, project: string, archived = 0): Promise<void> {
  await db.runAsync(
    `INSERT INTO knowledge_entries (id, content, summary, type, project_id, archived) VALUES (?, 'c', 's', ?, ?, ?)`,
    [id, type, project, archived]);
}
async function vector(entryId: number, needsReindex = 0): Promise<void> {
  await db.runAsync(
    `INSERT INTO knowledge_vectors (entry_id, vector, model, dimensions, content_hash, backend_kind, needs_reindex)
     VALUES (?, x'00', 'm', 384, 'h', 'onnx', ?)`, [entryId, needsReindex]);
}

describe('SA4E-468 collectCorpusMetrics', () => {
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    adapter = new SqliteDbAdapter(db as never) as unknown as DatabaseAdapter;
    await entry(1, 'CONTEXT', 'p1');
    await entry(2, 'CONTEXT', 'p1');
    await entry(3, 'DECISION', 'p1');
    await entry(4, 'WORKER_FINDING', 'p1');
    await entry(5, 'WORKER_TASK', 'p1');
    await entry(7, 'CONTEXT', 'p1', 1);   // archived: not counted
    await entry(8, 'CONTEXT', 'p2');
    await vector(1);
    await vector(2, 1);                   // needs_reindex: not counted
    await vector(8);
  });
  afterEach(async () => { await db.disconnect(); });

  it('UT-CM-01: counts entries by type, the searchable ratio and the vector count', async () => {
    const m = await collectCorpusMetrics(adapter);
    expect(m.entriesByType).toEqual({ CONTEXT: 3, DECISION: 1, WORKER_FINDING: 1, WORKER_TASK: 1 });
    expect(m.totalEntries).toBe(6);
    expect(m.searchableEntries).toBe(4);                 // WORKER_FINDING + WORKER_TASK are hidden
    expect(m.searchableRatio).toBeCloseTo(4 / 6, 4);
    expect(m.vectorCount).toBe(2);
    expect(m.vectorCoverage).toBeCloseTo(2 / 4, 4);
    expect(m.hiddenTypes).toEqual(['WORKER_FINDING', 'WORKER_TASK']);
  });

  it('UT-CM-02: the project scope narrows entries and vectors', async () => {
    const m = await collectCorpusMetrics(adapter, { projectId: 'p2' });
    expect(m.totalEntries).toBe(1);
    expect(m.vectorCount).toBe(1);
    expect(m.projectId).toBe('p2');
  });

  it('UT-CM-03: an empty corpus gives zero ratios (no division by zero)', async () => {
    const m = await collectCorpusMetrics(adapter, { projectId: 'nobody' });
    expect(m.totalEntries).toBe(0);
    expect(m.searchableRatio).toBe(0);
    expect(m.vectorCoverage).toBe(0);
  });

  it('UT-CM-04: the snapshot is read-only (no row changes)', async () => {
    const before = await db.allAsync<{ n: number }>('SELECT COUNT(*) AS n FROM knowledge_entries');
    await collectCorpusMetrics(adapter);
    const after = await db.allAsync<{ n: number }>('SELECT COUNT(*) AS n FROM knowledge_entries');
    expect(after).toEqual(before);
  });
});
