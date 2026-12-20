/**
 * SA4E-461 Wave 2 — Two-project isolation test (K10, AC2.6/AC2.9, FSD §6.2).
 *
 * DEV-level scope: the isolation MECHANISM on both engines — Project A + B
 * corpora, cross-read assertions, 0 cross-tenant findings per leg. The FULL
 * C4-gate run (3 legs × 2 engines × tool-surface vectors TS-1…TS-13, 50
 * vectors each, reviewer sign-off) is the QA execution (TDD §7.6/§7.7).
 *
 * PostgreSQL: the TEST-STACK database (sa4e_db_test, compose project
 * `sa4e-test`) — the fixture returns null when unreachable / 020 unapplied
 * and the suite SKIPS WITH A REASON (SA4E-467 U-20 pattern — never a silent
 * pass). The PG graph leg needs the kb-graph schema (not part of the memory
 * test stack) — covered by the QA full run.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from 'vitest';
import { MemoryEngine } from '../engine/index.js';
import { HybridSearchService } from '../engine/hybrid/HybridSearchService.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import { VectorLeg } from '../engine/hybrid/legs/VectorLeg.js';
import {
  createPgIsolationCorpus, seedSqliteCorpus, type IsolationCorpus,
} from '../engine/hybrid/__tests__/two-project-isolation-fixtures.js';
import { deterministicVector } from '../engine/hybrid/__tests__/hybrid-test-fixtures.js';

const PG_SKIP_REASON =
  'the PostgreSQL test stack (sa4e_db_test @ localhost:5433, migration 020 applied) '
  + 'is not reachable — the two-project isolation PG run is skipped, never silently passed';

/** A service over the corpus adapter with the REAL embedder (ONNX). */
function serviceOver(db: IsolationCorpus['db']): HybridSearchService {
  return new HybridSearchService({ db, engine: new MemoryEngine(db), embedder: EmbeddingService.getInstance() });
}

describe('SA4E-461 IT — two-project isolation (SQLite, 3 legs)', () => {
  let corpus: IsolationCorpus;
  let db: IsolationCorpus['db'];

  beforeAll(async () => {
    const seeded = await seedSqliteCorpus();
    corpus = seeded.corpus;
    db = seeded.db;
  });
  afterAll(async () => { await (db as { disconnect(): Promise<void> }).disconnect(); });

  it('TC-01a: vector leg — Project A context reads ONLY Project A vectors (50/50)', async () => {
    const leg = new VectorLeg(db);
    const query = deterministicQuery(corpus.projectIdA, 0);
    const result = await leg.search(query, corpus.projectIdA, 100);
    expect(result.rankedEntryIds.length).toBe(50);
    for (const id of result.rankedEntryIds) expect(corpus.entriesB).not.toContain(id);
  });

  it('TC-01b: vector leg — missing project context refuses (fail-closed)', async () => {
    const leg = new VectorLeg(db);
    const result = await leg.search(deterministicQuery(corpus.projectIdA, 0), '', 100);
    expect(result.rankedEntryIds).toEqual([]);
  });

  it('TC-02a: BM25 leg — Project A context finds ONLY Project A entries', async () => {
    const result = await serviceOver(db).search({
      query: 'hybrid retrieval pipeline segment', scopeCtx: { userId: 'iso', projectId: corpus.projectIdA }, limit: 100,
    });
    expect(result.results.length).toBeGreaterThan(0);
    for (const r of result.results) {
      expect(corpus.entriesB).not.toContain(r.entry.id);
      expect(r.entry.project_id).toBe(corpus.projectIdA);
    }
  });

  it('TC-02b: graph leg — Project A context never admits foreign nodes', async () => {
    // No graph nodes are seeded in the SQLite corpus — the leg returns empty
    // (the mechanism: searchNodes is project-scoped + fail-closed). The
    // seeded-nodes cross-tenant assertion lives in the GraphLeg unit suite.
    const result = await serviceOver(db).search({
      query: 'document topic', scopeCtx: { userId: 'iso', projectId: corpus.projectIdA }, limit: 100,
    });
    for (const r of result.results) expect(corpus.entriesB).not.toContain(r.entry.id);
  });

  it('TC-03: both directions — A cannot read B, B cannot read A (service level)', async () => {
    const fromA = await serviceOver(db).search({
      query: 'document topic', scopeCtx: { userId: 'iso', projectId: corpus.projectIdA }, limit: 100,
    });
    const fromB = await serviceOver(db).search({
      query: 'document topic', scopeCtx: { userId: 'iso', projectId: corpus.projectIdB }, limit: 100,
    });
    expect(fromA.results.length).toBe(50);
    expect(fromB.results.length).toBe(50);
    for (const r of fromA.results) expect(corpus.entriesB).not.toContain(r.entry.id);
    for (const r of fromB.results) expect(corpus.entriesA).not.toContain(r.entry.id);
  });
});

describe('SA4E-461 IT — two-project isolation (PostgreSQL test stack)', () => {
  let corpus: IsolationCorpus | null = null;

  beforeAll(async () => {
    corpus = await createPgIsolationCorpus(`r${Date.now().toString(36).slice(-6)}`);
  }, 60_000); // PG connect + schema probe + seeding — the 10s default hookTimeout is too tight under parallel load.
  afterAll(async () => { await corpus?.cleanup?.(); });

  it('TC-04: PG vector leg — 0 cross-tenant vectors (AC2.6/AC2.9)', async (ctx: TestContext) => {
    if (!corpus) ctx.skip(PG_SKIP_REASON);
    const leg = new VectorLeg(corpus!.db);
    const query = deterministicQuery(corpus!.projectIdA, 0);
    const result = await leg.search(query, corpus!.projectIdA, 100);
    expect(result.rankedEntryIds.length).toBe(5);
    for (const id of result.rankedEntryIds) expect(corpus!.entriesB).not.toContain(id);
  });

  it('TC-05: PG BM25 leg — tsvector path, 0 cross-tenant entries (IC-53 parity)', async (ctx: TestContext) => {
    if (!corpus) ctx.skip(PG_SKIP_REASON);
    const result = await serviceOver(corpus!.db).search({
      query: 'hybrid retrieval pipeline segment',
      scopeCtx: { userId: 'iso', projectId: corpus!.projectIdA }, limit: 100,
    });
    expect(result.results.length).toBeGreaterThan(0);
    for (const r of result.results) {
      expect(corpus!.entriesB).not.toContain(r.entry.id);
      expect(r.entry.project_id).toBe(corpus!.projectIdA);
    }
  });

  it('TC-06: PG fail-closed — missing project context refuses', async (ctx: TestContext) => {
    if (!corpus) ctx.skip(PG_SKIP_REASON);
    const leg = new VectorLeg(corpus!.db);
    const result = await leg.search(deterministicQuery(corpus!.projectIdA, 0), '', 100);
    expect(result.rankedEntryIds).toEqual([]);
  });
});

/** A deterministic query vector (the fixtures' vector space). */
function deterministicQuery(projectId: string, index: number): number[] {
  return deterministicVector(projectId, index);
}
