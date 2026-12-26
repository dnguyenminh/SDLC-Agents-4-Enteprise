/**
 * SA4E-481 (SEC-05): Integration tests for `ref_name` isolation + explicit
 * `NULL` fallback in both `hybrid/` and `crag/` retrieval legs on `makeTempDb()`.
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTempDb, type TempDb } from './sa4e-testkit.js';
import { ensureRefIsolationSchema } from '../modules/memory/refs/ref-isolation-schema-ensure.js';
import { applyChunkMigration020 } from '../modules/memory/migrations/020-add-knowledge-chunk-project-id.js';
import { deterministicVector, MIGRATION_OPTS } from '../modules/memory/engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { EMBEDDING_DIMENSIONS } from '../modules/memory/vector/bytea-to-vector.js';
import { DEFAULT_ACTIVE_MODEL } from '../modules/memory/vector/provenance.js';
import { VectorLeg } from '../modules/memory/engine/hybrid/legs/VectorLeg.js';
import { RrfFusionStage } from '../modules/memory/engine/hybrid/RrfFusionStage.js';
import { HybridSearchService } from '../modules/memory/engine/hybrid/HybridSearchService.js';
import { runCorrectiveSearch } from '../modules/memory/crag/crag-search.js';
import { setKbRagForTest } from '../config/kb-rag/kb-rag-store.js';
import type { ScopeContext } from '../modules/memory/models.js';
import type { ParsedSearchFilters } from '../modules/memory/search-filters.js';

const PROJECT = 'proj-481-sec05';
const USER_1: ScopeContext = { projectId: PROJECT, userId: 'u1', scope: 'WORKSPACE' };

let tmp: TempDb;

async function seedEntryWithChunk(opts: {
  content: string;
  summary: string;
  refName: string | null;
  scope?: 'WORKSPACE' | 'PROJECT' | 'USER';
  userId?: string;
  vecIndex?: number;
}): Promise<number> {
  const db = tmp.engine.getAdapter();
  const scope = opts.scope ?? 'WORKSPACE';
  const userId = opts.userId ?? 'u1';
  const res = await db.runAsync(
    `INSERT INTO knowledge_entries (content, summary, type, tier, scope, project_id, user_id, ref_name, tags)
     VALUES (?, ?, 'DECISION', 'WORKING', ?, ?, ?, ?, '')`,
    [opts.content, opts.summary, scope, PROJECT, userId, opts.refName],
  );
  const entryId = Number(res.lastInsertRowid);
  const ch = await db.runAsync(
    `INSERT INTO knowledge_chunk
       (entry_id, source_file_path, page, heading_path, chunk_index, token_count,
        content_hash, type, tier, scope, project_id, ref_name, actor, actor_source, trust_tier, body)
     VALUES (?, ?, 1, 'H1', 0, 10, ?, 'DECISION', 'WORKING', ?, ?, ?, 'tester', 'explicit', 'trusted', ?)`,
    [entryId, `docs/${entryId}.md`, createHash('sha256').update(`h-${entryId}`).digest('hex'), scope, PROJECT, opts.refName, opts.content],
  );
  const chunkId = Number(ch.lastInsertRowid);
  const buf = Buffer.from(new Float32Array(deterministicVector(PROJECT, opts.vecIndex ?? entryId)).buffer);
  await db.runAsync(
    `INSERT INTO knowledge_chunk_vector
       (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
        needs_reindex, provenance_source, provenance_confidence, actor, actor_source, project_id)
     VALUES (?, ?, ?, ?, ?, 'onnx', 0, 'chunk_ingest', 'verified_recompute', 'tester', 'explicit', ?)`,
    [chunkId, buf, DEFAULT_ACTIVE_MODEL, EMBEDDING_DIMENSIONS, createHash('sha256').update(`v-${chunkId}`).digest('hex'), PROJECT],
  );
  return entryId;
}

function makeParsed(refName: string | null): ParsedSearchFilters {
  return { filters: { refName } };
}

beforeEach(async () => {
  tmp = await makeTempDb();
  await ensureRefIsolationSchema(tmp.engine.getAdapter());
  await applyChunkMigration020(tmp.engine.getAdapter(), MIGRATION_OPTS);
  setKbRagForTest({ hybridSearchEnabled: 'false', cragEnabled: 'false' });
});

afterEach(async () => {
  setKbRagForTest(null);
  await tmp.close();
});

describe('SA4E-481 SEC-05 — hybrid/ ref_name isolation & NULL fallback', () => {
  it('VectorLeg filters active ref and refNameNullOnly, keeping no-ref backward compat', async () => {
    const idA = await seedEntryWithChunk({ content: 'sec05 alpha', summary: 'A', refName: 'branch-A', vecIndex: 1 });
    const idB = await seedEntryWithChunk({ content: 'sec05 beta', summary: 'B', refName: 'branch-B', vecIndex: 2 });
    const idN = await seedEntryWithChunk({ content: 'sec05 null', summary: 'N', refName: null, scope: 'PROJECT', vecIndex: 3 });
    const leg = new VectorLeg(tmp.engine.getAdapter());
    const qv = deterministicVector(PROJECT, 1);

    expect((await leg.search(qv, PROJECT, 10, { refName: 'branch-A' })).rankedEntryIds).toEqual([idA]);
    expect((await leg.search(qv, PROJECT, 10, { refNameNullOnly: true })).rankedEntryIds).toEqual([idN]);
    const all = (await leg.search(qv, PROJECT, 10)).rankedEntryIds;
    expect(all.sort()).toEqual([idA, idB, idN].sort());
  });

  it('RrfFusionStage drops foreign-branch candidates from vector/graph legs & enforces user_id', async () => {
    const idA = await seedEntryWithChunk({ content: 'fusion alpha', summary: 'A', refName: 'branch-A' });
    const idB = await seedEntryWithChunk({ content: 'fusion beta', summary: 'B', refName: 'branch-B' });
    const idNU1 = await seedEntryWithChunk({ content: 'fusion null u1', summary: 'N1', refName: null, scope: 'WORKSPACE', userId: 'u1' });
    const idNU2 = await seedEntryWithChunk({ content: 'fusion null u2', summary: 'N2', refName: null, scope: 'WORKSPACE', userId: 'u2' });
    const fusion = new RrfFusionStage(tmp.engine.getAdapter());
    const legs = [{ leg: 'vector' as const, rankedEntryIds: [idB, idA, idNU1, idNU2] }];

    const pass1 = await fusion.fuse(legs, USER_1, { refName: 'branch-A' });
    expect(pass1.ranked.map((r) => r.entry.id)).toEqual([idA]);

    const pass2 = await fusion.fuse(legs, USER_1, { refNameNullOnly: true });
    expect(pass2.ranked.map((r) => r.entry.id)).toEqual([idNU1]);
  });

  it('HybridSearchService isolates branch-A from branch-B and executes Pass 2 NULL fallback', async () => {
    const idA = await seedEntryWithChunk({ content: 'quantum ledger alpha', summary: 'ledger A', refName: 'branch-A', vecIndex: 1 });
    const idB = await seedEntryWithChunk({ content: 'quantum ledger beta', summary: 'ledger B', refName: 'branch-B', vecIndex: 2 });
    const idN = await seedEntryWithChunk({ content: 'quantum ledger shared', summary: 'ledger NULL', refName: null, scope: 'PROJECT', vecIndex: 3 });
    const service = new HybridSearchService({
      db: tmp.engine.getAdapter(),
      engine: tmp.engine,
      embedder: { generateEmbeddingDetailed: async () => ({ vector: deterministicVector(PROJECT, 1), modelId: DEFAULT_ACTIVE_MODEL }) },
    });

    const resA = await service.search({ query: 'quantum ledger', scopeCtx: USER_1, filters: { refName: 'branch-A' } });
    expect(resA.results.map((r) => r.entry.id)).toEqual([idA]);
    expect(resA.refFallbackUsed).toBeUndefined();

    const resC = await service.search({ query: 'quantum ledger', scopeCtx: USER_1, filters: { refName: 'branch-C' } });
    expect(resC.results.map((r) => r.entry.id)).toEqual([idN]);
    expect(resC.refFallbackUsed).toBe(true);
    expect(resC.results.map((r) => r.entry.id)).not.toContain(idB);
  });
});

describe('SA4E-481 SEC-05 — crag/ ref_name isolation & NULL fallback', () => {
  it('legacy CRAG leg isolates branch-A and falls back to NULL on branch-C without leaking B or u2', async () => {
    await seedEntryWithChunk({ content: 'orbit token branchA', summary: 'orbit A', refName: 'branch-A' });
    await seedEntryWithChunk({ content: 'orbit token branchB', summary: 'orbit B', refName: 'branch-B' });
    await seedEntryWithChunk({ content: 'orbit token sharedNull', summary: 'orbit NULL', refName: null, scope: 'PROJECT' });
    await seedEntryWithChunk({ content: 'orbit token privateU2', summary: 'orbit U2', refName: null, scope: 'USER', userId: 'u2' });
    setKbRagForTest({ cragEnabled: 'true', hybridSearchEnabled: 'false', cragMaxRounds: '0' });

    const outA = await runCorrectiveSearch(tmp.engine, USER_1, { query: 'orbit token', limit: 10 }, makeParsed('branch-A'));
    expect(outA).toContain('orbit A');
    expect(outA).not.toContain('orbit B');
    expect(outA).not.toContain('orbit U2');

    const outC = await runCorrectiveSearch(tmp.engine, USER_1, { query: 'orbit token', limit: 10 }, makeParsed('branch-C'));
    expect(outC).toContain('orbit NULL');
    expect(outC).not.toContain('orbit A');
    expect(outC).not.toContain('orbit B');
    expect(outC).not.toContain('orbit U2');
  });

  it('hybrid CRAG leg isolates branch-A and falls back to NULL on branch-C without leaking B', async () => {
    const idA = await seedEntryWithChunk({ content: 'nebula policy branchA', summary: 'nebula A', refName: 'branch-A' });
    const idB = await seedEntryWithChunk({ content: 'nebula policy branchB', summary: 'nebula B', refName: 'branch-B' });
    const idN = await seedEntryWithChunk({ content: 'nebula policy sharedNull', summary: 'nebula NULL', refName: null, scope: 'PROJECT' });
    setKbRagForTest({ cragEnabled: 'true', hybridSearchEnabled: 'true', cragMaxRounds: '0' });

    const outA = JSON.parse(await runCorrectiveSearch(tmp.engine, USER_1, { query: 'nebula policy', limit: 10 }, makeParsed('branch-A')));
    const idsA = (outA.data.results as Array<{ id: string }>).map((i) => i.id);
    expect(idsA).toEqual([String(idA)]);
    expect(idsA).not.toContain(String(idB));

    const outC = JSON.parse(await runCorrectiveSearch(tmp.engine, USER_1, { query: 'nebula policy', limit: 10 }, makeParsed('branch-C')));
    const idsC = (outC.data.results as Array<{ id: string }>).map((i) => i.id);
    expect(idsC).toEqual([String(idN)]);
    expect(idsC).not.toContain(String(idA));
    expect(idsC).not.toContain(String(idB));
  });
});
