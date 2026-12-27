/**
 * SA4E-471 AC-E.3 / AC-E.6 / root cause — edge lifecycle on a real SQLite KB:
 * the production ingest path creates edges, an update refreshes them, a delete removes them (0 orphans),
 * edges carry the chunk ids, SUPERSEDES survives a refresh.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { ScopeContext } from '../../models.js';
import { MemoryEngine } from '../../engine/core.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { handleIngest } from '../../dispatchers/crud-ingest.js';
import { EdgeLifecycle } from '../EdgeLifecycle.js';
import { insertEdgesIfAbsent } from '../EdgeWriter.js';
import { DG_PROJECT, edgeKeys, loadGroundTruth, orphanCount, seedDocs } from './doc-graph-fixtures.js';
const scope = { projectId: DG_PROJECT, userId: 'tester' } as ScopeContext;
describe('SA4E-471 edge lifecycle (SQLite)', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;
  beforeEach(async () => { db = await makeHybridDb(); engine = new MemoryEngine(db); });
  afterEach(async () => { await db.disconnect(); });
  it('E.3 ingest: mem_ingest (production path) creates the edges of the new entry', async () => {
    await handleIngest(engine, scope, undefined, { content: 'Decision ADR-12: move the KB to PostgreSQL.', summary: 'ADR-12', type: 'DECISION' });
    await handleIngest(engine, scope, undefined, { content: 'The store TDD implements ADR-12.', summary: 'TDD store', type: 'CONTEXT' });
    const rows = await db.allAsync<{ relation: string }>('SELECT relation FROM knowledge_graph_edges');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.relation)).toContain('DISCUSSES');
  });
  it('E.3 update: refreshing an entry replaces its extracted edges (stale ones removed)', async () => {
    await seedDocs(db, loadGroundTruth().corpus);
    const life = new EdgeLifecycle(db);
    await life.refreshEntry({ entryId: 2, content: 'Implements ADR-12 with the PostgresAdapter class.', projectId: DG_PROJECT });
    expect(await edgeKeys(db)).toEqual(['2>1:DISCUSSES', '2>5:REFERENCES']);
    const res = await life.refreshEntry({ entryId: 2, content: 'No longer about the decision; uses PostgresAdapter.', projectId: DG_PROJECT });
    expect(res).toMatchObject({ deleted: 2, inserted: 1 });
    expect(await edgeKeys(db)).toEqual(['2>5:REFERENCES']);
  });
  it('E.3 update keeps non-extracted relations (SUPERSEDES)', async () => {
    await seedDocs(db, loadGroundTruth().corpus);
    await insertEdgesIfAbsent(db, [{ sourceId: 2, targetId: 7, label: 'SUPERSEDES', weight: 1 }]);
    await new EdgeLifecycle(db).refreshEntry({ entryId: 2, content: 'nothing to link', projectId: DG_PROJECT });
    expect(await edgeKeys(db)).toEqual(['2>7:SUPERSEDES']);
  });
  it('E.3 delete: deleting an entry removes edges in both directions, 0 orphans', async () => {
    await seedDocs(db, loadGroundTruth().corpus);
    const life = new EdgeLifecycle(db);
    for (const id of [1, 2, 3, 4]) {
      const doc = loadGroundTruth().corpus.find((d) => d.id === id)!;
      await life.refreshEntry({ entryId: id, content: doc.content, source: doc.source, projectId: DG_PROJECT });
    }
    expect((await edgeKeys(db)).some((k) => k.startsWith('1>') || k.includes('>1:'))).toBe(true);
    await engine.deleteEntry(1);
    expect((await edgeKeys(db)).some((k) => k.startsWith('1>') || k.includes('>1:'))).toBe(false);
    expect(await orphanCount(db)).toBe(0);
  });
  it('idempotent writer: the same edge twice is stored once', async () => {
    await seedDocs(db, loadGroundTruth().corpus);
    const e = { sourceId: 1, targetId: 2, label: 'DISCUSSES', weight: 0.5 };
    expect(await insertEdgesIfAbsent(db, [e, e])).toBe(1);
    expect(await insertEdgesIfAbsent(db, [e])).toBe(0);
  });
  it('E.6 edges carry entry_id + chunk_id of the chunk holding the reference', async () => {
    await seedDocs(db, loadGroundTruth().corpus);
    for (const [chunk, entry, body] of [[11, 1, 'Decision ADR-12: move the KB.'], [21, 2, 'intro'], [22, 2, 'implements ADR-12']] as const) {
      await db.runAsync(
        `INSERT INTO knowledge_chunk (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count, content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
         VALUES (?, ?, 'f.md', 1, 'H', ?, 5, ?, 'DECISION', 'WORKING', 'PROJECT', ?, 't', 'explicit', 'trusted', ?)`,
        [chunk, entry, chunk % 10, String(chunk).padEnd(64, 'a'), DG_PROJECT, body]);
    }
    await new EdgeLifecycle(db).refreshEntry({ entryId: 2, content: 'implements ADR-12', projectId: DG_PROJECT });
    const row = await db.getAsync<Record<string, number>>('SELECT source_id, target_id, source_chunk_id, target_chunk_id FROM knowledge_graph_edges');
    expect(row).toMatchObject({ source_id: 2, target_id: 1, source_chunk_id: 22, target_chunk_id: 11 });
  });
});
