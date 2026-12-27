/**
 * SA4E-470 integration — mem_search with kbRag.cragEnabled on a real SQLite KB and a fake LLM:
 * accept, rewrite (fake LLM), code-symbol fallback, out-of-scope -> "không đủ dữ liệu" + sources tried,
 * cross-project isolation, flag off = previous behaviour.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { HybridSearchService } from '../../engine/hybrid/HybridSearchService.js';
import { HybridSearchError } from '../../engine/hybrid/types.js';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import type { ScopeContext } from '../../models.js';
import { MemoryEngine } from '../../engine/core.js';
import { makeHybridDb, seedProject } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { handleSearch } from '../../dispatchers/search.js';
import { setCragLlm } from '../crag-llm.js';
import type { LLMClient } from '../../generation/LLMClient.js';
const P = 'proj-crag-it';
const scope = { projectId: P, userId: 'tester' } as ScopeContext;
const fakeLlm = (reply: string): LLMClient => ({ complete: async () => ({ content: reply }) }) as never;
describe('SA4E-470 mem_search corrective path (SQLite + fake LLM)', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;
  const search = (query: string) => handleSearch(engine, scope, { query });
  beforeAll(async () => {
    db = await makeHybridDb();
    engine = new MemoryEngine(db);
    await seedProject(db, P, [
      { content: 'The otter migration plan moves the colony north in spring.', summary: 'otter migration plan' },
      { content: 'Otter migration needs a river survey before the move.', summary: 'otter river survey' },
    ]);
    await seedProject(db, 'proj-foreign', [{ content: 'Secret walrus budget of another tenant.', summary: 'walrus budget' }]);
    await db.exec(`CREATE TABLE code_symbol (id TEXT PRIMARY KEY, project_id TEXT, snapshot_id TEXT, sfr_id TEXT, name TEXT, kind TEXT, signature TEXT, start_line INTEGER, end_line INTEGER);
      CREATE TABLE source_file_revision (id TEXT PRIMARY KEY, relative_path TEXT);
      INSERT INTO source_file_revision VALUES ('f1', 'src/engine/context/token-budget-manager.ts');
      INSERT INTO code_symbol VALUES ('s1', '${P}', 'snap', 'f1', 'TokenBudgetManager', 'class', 'class TokenBudgetManager', 14, 80);`);
    setKbRagForTest({ cragEnabled: 'true', hybridSearchEnabled: 'false' });
  });
  afterAll(async () => { setKbRagForTest(null); setCragLlm(undefined); await db.disconnect(); });
  it('accept: a KB hit is returned with the CRAG verdict', async () => {
    setCragLlm(null);
    const out = await search('otter migration plan');
    expect(out).toContain('otter migration plan');
    expect(out).toMatch(/\[CRAG\] score=\d\.\d+ rewrites=0 sources=kb_semantic/);
  });
  it('rewrite: a paraphrase with no KB hit is rewritten by the (fake) LLM and found', async () => {
    setCragLlm(fakeLlm('otter migration'));
    const out = await search('relocating aquatic mammals colony');
    expect(out).toContain('otter');
    expect(out).toMatch(/rewrites=1/);
  });
  it('D.4 code fallback: a code question is answered from the symbol index', async () => {
    setCragLlm(null);
    const out = await search('TokenBudgetManager usage');
    expect(out).toContain('Origin: search_symbols');
    expect(out).toContain('token-budget-manager.ts');
  });
  it('D.3/D.6 out-of-scope: "không đủ dữ liệu" with the sources tried and the reason', async () => {
    setCragLlm(fakeLlm('pancake syrup'));
    const out = await search('best pancake recipe');
    expect(out).toContain('không đủ dữ liệu');
    expect(out).toContain('Sources tried: kb_semantic, search_symbols, kb_graph_query');
    expect(out).toMatch(/Reason: best score/);
  });
  it('isolation: another project entry never appears on any CRAG leg', async () => {
    setCragLlm(fakeLlm('walrus budget'));
    expect(await search('walrus budget')).not.toContain('Secret walrus');
  });
  it('flag off: the previous mem_search output (no CRAG block)', async () => {
    setKbRagForTest({ cragEnabled: 'false', hybridSearchEnabled: 'false' });
    const out = await search('otter migration plan');
    expect(out).toContain('otter migration plan');
    expect(out).not.toContain('[CRAG]');
    setKbRagForTest({ cragEnabled: 'true', hybridSearchEnabled: 'false' });
  });
});

describe('SA4E-470 B1-1: hybrid failures surface the error envelope (SQLite)', () => {
  let db: SqliteAdapter;
  let engine: MemoryEngine;
  beforeAll(async () => {
    db = await makeHybridDb();
    engine = new MemoryEngine(db);
    await seedProject(db, P, [{ content: 'The otter migration plan.', summary: 'otter migration plan' }]);
    setKbRagForTest({ cragEnabled: 'true', hybridSearchEnabled: 'true' });
    setCragLlm(null);
  });
  afterAll(async () => { vi.restoreAllMocks(); setKbRagForTest(null); setCragLlm(undefined); await db.disconnect(); });
  it('all legs failed: the code is returned, no "không đủ dữ liệu"', async () => {
    vi.spyOn(HybridSearchService.prototype, 'search').mockRejectedValue(new HybridSearchError('HYBRID_ALL_LEGS_FAILED', 'all retrieval legs failed'));
    const out = JSON.parse(await handleSearch(engine, scope, { query: 'otter migration plan' }));
    expect(out).toMatchObject({ data: null, error: { code: 'HYBRID_ALL_LEGS_FAILED' } });
    expect(JSON.stringify(out)).not.toContain('không đủ dữ liệu');
    vi.restoreAllMocks();
  });
  it('invalid filter: INVALID_FILTER envelope from the real hybrid service', async () => {
    const out = JSON.parse(await handleSearch(engine, scope, { query: 'otter', tier: ' ' }));
    expect(out).toMatchObject({ data: null, error: { code: 'INVALID_FILTER' } });
  });
});
