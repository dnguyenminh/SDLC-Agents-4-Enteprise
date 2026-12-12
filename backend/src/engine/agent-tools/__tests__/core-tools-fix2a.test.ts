/**
 * SA4E-411 DEV-FIX-2A — SA4E-420 reproduction tests (TA-REVIEW-B §2):
 *  #7 call graph (kind filter / dedupe / node cap), D420-3 pagination with
 *  kind/path filters, D420-5 vector failure must not be swallowed silently,
 *  unconditional cursor test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools, MAX_GRAPH_NODES, vectorFailureLogger } from '../core-tools.js';
import { makeRetrievalDb, P } from '../../retrieval/__tests__/retrieval-fixtures.js';

const PIN = { repository_id: 'r1', commit_id: 'c1', index_snapshot_id: 'S1' };

describe('SA4E-420 DEV-FIX-2A', () => {
  let db: SqliteAdapter;
  let tools: CoreAgentTools;
  const embed = () => Buffer.alloc(16);
  beforeEach(async () => {
    db = await makeRetrievalDb();
    tools = new CoreAgentTools(db as any, new SnapshotRetrievalService(db as any), embed, async () => '');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    if (db.isConnected()) await db.disconnect();
  });

  it('#7: CALLEES counts only CALLS edges and returns each symbol once (USES edge + 2 PROVEN rows must not duplicate)', async () => {
    db.exec(`INSERT INTO relationship_evidence (id, project_id, snapshot_id, relationship_id, evidence_kind, excerpt)
             VALUES ('ev1b', '${P}', 'S1', 'rel1', 'PROVEN', 'second proof');`);
    const r = await tools.queryCallGraph(PIN, 'symLogin', 'CALLEES');
    expect(r.data.map((n) => n.id)).toEqual(['symUtil']);
    expect(r.data[0].evidence).toBe('direct');
  });

  it('#7: CALLERS ignores non-CALLS edges', async () => {
    db.exec(`INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind)
             VALUES ('relImp', '${P}', 'S1', 'symAuth', 'symUtil', 'IMPORTS');`);
    const r = await tools.queryCallGraph(PIN, 'symUtil', 'CALLERS');
    expect(r.data.map((n) => n.id)).toEqual(['symLogin']);
  });

  it('#7: node cap — result is capped at MAX_GRAPH_NODES and flagged truncated', async () => {
    const n = MAX_GRAPH_NODES + 5;
    const syms = Array.from({ length: n }, (_, i) =>
      `('cs${i}', '${P}', 'S1', 'f1', 'caller${i}', 'function', 1, 2)`).join(',');
    const rels = Array.from({ length: n }, (_, i) =>
      `('cr${i}', '${P}', 'S1', 'cs${i}', 'symUtil', 'CALLS')`).join(',');
    db.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line) VALUES ${syms};
             INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind) VALUES ${rels};`);
    const r = await tools.queryCallGraph(PIN, 'symUtil', 'CALLERS');
    expect(r.data.length).toBe(MAX_GRAPH_NODES);
    expect(r.truncated).toBe(true);
  });

  /** Lexical-only tools: the embedder fails, so ranking comes purely from BM25 (warn silenced). */
  function lexicalOnly(): CoreAgentTools {
    vi.spyOn(vectorFailureLogger, 'warn').mockImplementation(() => undefined);
    return new CoreAgentTools(db as any, new SnapshotRetrievalService(db as any),
      () => { throw new Error('no embedder'); }, async () => '');
  }

  /** 12 'function' chunks that outrank one 'class' chunk for the term "zeta". */
  function seedZeta(): void {
    const syms: string[] = [];
    const chunks: string[] = [];
    const fts: string[] = [];
    for (let i = 0; i < 12; i++) {
      syms.push(`('zf${i}', '${P}', 'S1', 'f4', 'zfn${i}', 'function', 1, 2)`);
      chunks.push(`('zc${i}', '${P}', 'S1', 'zf${i}', 'f4', ${i + 10}, 1, 2, 'blob://z${i}', 5)`);
      fts.push(`('zc${i}', 'zeta zeta zeta zeta')`);
    }
    syms.push(`('zcls', '${P}', 'S1', 'f1', 'ZetaClass', 'class', 1, 2)`);
    chunks.push(`('zcc', '${P}', 'S1', 'zcls', 'f1', 99, 1, 2, 'blob://zcc', 5)`);
    fts.push(`('zcc', 'zeta plus many other unrelated filler words to lower the bm25 rank of this chunk')`);
    db.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line) VALUES ${syms.join(',')};
             INSERT INTO code_chunk (id, project_id, snapshot_id, symbol_id, sfr_id, chunk_index, start_line, end_line, content_ref, token_count) VALUES ${chunks.join(',')};
             INSERT INTO code_chunk_fts (chunk_id, content) VALUES ${fts.join(',')};`);
  }

  it('D420-3: kind filter is applied BEFORE the page limit (low-ranked class still returned with limit=1)', async () => {
    seedZeta();
    const r = await lexicalOnly().searchSymbols(PIN, { query: 'zeta', kind: 'class', limit: 1 });
    expect(r.data.map((e) => e.name)).toEqual(['ZetaClass']);
  });

  it('D420-3: path_filter is applied BEFORE the page limit', async () => {
    seedZeta();
    const r = await lexicalOnly().searchSymbols(PIN, { query: 'zeta', path_filter: 'src/auth.ts', limit: 1 });
    expect(r.data.map((e) => e.name)).toEqual(['ZetaClass']);
  });

  it('pagination (unconditional): limit=5 over 13 hits is truncated, cursor offset:5, page 2 disjoint and complete', async () => {
    seedZeta();
    const lex = lexicalOnly();
    const p1 = await lex.searchSymbols(PIN, { query: 'zeta', limit: 5 });
    expect(p1.truncated).toBe(true);
    expect(p1.nextPageCursor).toBe('offset:5');
    const p2 = await lex.searchSymbols(PIN, { query: 'zeta', limit: 5 }, 5);
    const p3 = await lex.searchSymbols(PIN, { query: 'zeta', limit: 5 }, 10);
    const ids = [...p1.data, ...p2.data, ...p3.data].map((e) => e.chunkId);
    expect(new Set(ids).size).toBe(13);
    expect(p3.truncated).toBe(false);
    expect(p3.nextPageCursor).toBeUndefined();
  });

  it('D420-5: a failing vector path degrades to lexical but is reported (warn), not swallowed', async () => {
    const warn = vi.spyOn(vectorFailureLogger, 'warn').mockImplementation(() => undefined);
    const boom = new CoreAgentTools(db as any, new SnapshotRetrievalService(db as any),
      () => { throw new Error('embedder down'); }, async () => '');
    const r = await boom.searchSymbols(PIN, { query: 'authorization' });
    expect(r.data.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(((warn.mock.calls[0][0] as any).err as Error).message).toBe('embedder down');
    warn.mockRestore();
  });
});
