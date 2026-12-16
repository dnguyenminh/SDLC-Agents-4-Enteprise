/**
 * KbVectorStore — SA4E-467 unit tests (TDD §13.6).
 *
 * The store is exercised with a FAKE adapter so the generated SQL and the
 * parameter order are asserted exactly (the PostgreSQL and the SQLite
 * dialects differ — the `embedding` column is PostgreSQL-only).
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { KbVectorStore } from '../vector-store.js';
import { VectorRuntimeMetrics } from '../ann-circuit-breaker.js';

const logger = pino({ level: 'silent' });

/** A logger stub that captures the WARN payloads. */
function warnSpy(): { logger: Logger; warns: Array<Record<string, any>> } {
  const warns: Array<Record<string, any>> = [];
  const logger = { warn: (p: Record<string, any>) => warns.push(p) } as unknown as Logger;
  return { logger, warns };
}

/** A captured statement. */
interface Captured {
  sql: string;
  params: unknown[];
}

/** A fake adapter that records the statements it receives. */
function fakeAdapter(engine: 'sqlite' | 'postgresql', rows: unknown[] = []) {
  const captured: Captured[] = [];
  const adapter = {
    getEngine: () => engine,
    runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      captured.push({ sql, params });
      return { changes: 1, lastInsertRowid: 1 };
    }),
    getAsync: vi.fn(async () => rows[0]),
    allAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      captured.push({ sql, params });
      return rows;
    }),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, captured };
}

/** A canonical vector row. */
function row(overrides: Partial<Parameters<KbVectorStore['upsert']>[0]> = {}) {
  return {
    entryId: 42,
    vector: Buffer.alloc(1536),
    embeddingLiteral: '[0.1,0.2]',
    model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    dimensions: 384,
    contentHash: 'abc',
    source: 'documents/SA4E-1',
    backendKind: 'onnx' as const,
    needsReindex: false,
    provenanceSource: 'legacy_bytea_converted' as const,
    provenanceConfidence: 'measured' as const,
    ...overrides,
  };
}

describe('SA4E-467 KbVectorStore.upsert', () => {
  it('writes the pgvector column on PostgreSQL', async () => {
    const { adapter, captured } = fakeAdapter('postgresql');
    const store = new KbVectorStore(adapter, logger);
    await store.upsert(row());
    expect(captured).toHaveLength(1);
    expect(captured[0].sql).toContain('embedding');
    expect(captured[0].sql).toContain('?::vector');
    expect(captured[0].sql).toContain('ON CONFLICT (entry_id) DO UPDATE');
    expect(captured[0].params).toContain('[0.1,0.2]');
    expect(captured[0].params).toContain('legacy_bytea_converted');
  });

  it('omits the pgvector column on SQLite (the logical parity branch)', async () => {
    const { adapter, captured } = fakeAdapter('sqlite');
    const store = new KbVectorStore(adapter, logger);
    await store.upsert(row());
    expect(captured[0].sql).not.toContain('embedding');
    expect(captured[0].sql).not.toContain('::vector');
    expect(captured[0].sql).toContain('ON CONFLICT (entry_id) DO UPDATE');
  });

  it('reports the engine capability', async () => {
    const pg = new KbVectorStore(fakeAdapter('postgresql').adapter, logger);
    const lite = new KbVectorStore(fakeAdapter('sqlite').adapter, logger);
    expect(pg.isPostgres).toBe(true);
    expect(lite.isPostgres).toBe(false);
  });
});

describe('SA4E-467 KbVectorStore reads', () => {
  it('maps a DB row onto the shared row contract', async () => {
    const { adapter } = fakeAdapter('postgresql', [{
      entry_id: 7, vector: Buffer.alloc(1536), model: 'm', dimensions: 384,
      content_hash: 'h', source: 's', backend_kind: 'onnx', needs_reindex: false,
      provenance_source: 'live_onnx', provenance_confidence: 'measured',
    }]);
    const store = new KbVectorStore(adapter, logger);
    const found = await store.findByEntryId(7);
    expect(found?.entryId).toBe(7);
    expect(found?.contentHash).toBe('h');
    expect(found?.backendKind).toBe('onnx');
    expect(found?.provenanceSource).toBe('live_onnx');
  });

  it('returns undefined when the row is absent', async () => {
    const { adapter } = fakeAdapter('postgresql', []);
    const store = new KbVectorStore(adapter, logger);
    expect(await store.findByEntryId(7)).toBeUndefined();
  });

  it('groups the counts by provenance and by backend kind', async () => {
    const { adapter } = fakeAdapter('postgresql', [
      { provenance_source: 'legacy_bytea_converted', backend_kind: 'onnx', cnt: 2010 },
      { provenance_source: 'legacy_bytea_hash_space', backend_kind: 'hash', cnt: 581 },
    ]);
    const store = new KbVectorStore(adapter, logger);
    expect(await store.countByProvenance()).toEqual({
      legacy_bytea_converted: 2010, legacy_bytea_hash_space: 581,
    });
    expect(await store.countByBackendKind()).toEqual({ onnx: 2010, hash: 581 });
  });

  it('reports the HNSW index presence only on PostgreSQL', async () => {
    const pg = new KbVectorStore(fakeAdapter('postgresql', [{ cnt: 1 }]).adapter, logger);
    const lite = new KbVectorStore(fakeAdapter('sqlite', [{ cnt: 1 }]).adapter, logger);
    expect(await pg.annIndexPresent()).toBe(true);
    expect(await lite.annIndexPresent()).toBe(false);
  });
});

describe('SA4E-467 KbVectorStore.annSearch', () => {
  it('sets hnsw.ef_search and the SELECT inside ONE transaction', async () => {
    const { adapter, captured } = fakeAdapter('postgresql', []);
    const store = new KbVectorStore(adapter, logger);
    await store.annSearch('[0.1]', { limit: 10, efSearch: 100, model: 'm' });
    expect(captured[0].sql).toContain('SET LOCAL hnsw.ef_search = 100');
    expect(captured[1].sql).toContain('ORDER BY v.embedding <=> ?::vector');
    expect(captured[1].sql).toContain('v.needs_reindex = false');
    expect(captured[1].sql).toContain('v.dimensions = ?');
    expect(captured[1].sql).toContain('v.model = ?');
  });

  it('refuses to run on a non-PostgreSQL engine', async () => {
    const { adapter } = fakeAdapter('sqlite', []);
    const store = new KbVectorStore(adapter, logger);
    await expect(store.annSearch('[0.1]', { limit: 10, efSearch: 100, model: 'm' }))
      .rejects.toThrow(/PostgreSQL/);
  });
});

describe('SA4E-467 the undecodable bytea is never dropped silently (M7)', () => {
  it('logs the entry_id + the reason and counts every skipped row', async () => {
    const corrupt = Buffer.alloc(1536);
    corrupt.writeFloatLE(Number.NaN, 0);
    const { adapter } = fakeAdapter('sqlite', [
      { entry_id: 7, vector: Buffer.alloc(10), model: 'm', dimensions: 384,
        source: 's', type: 'CONTEXT', summary: 'x' },
      { entry_id: 8, vector: corrupt, model: 'm', dimensions: 384,
        source: 's', type: 'CONTEXT', summary: 'x' },
      { entry_id: 9, vector: Buffer.alloc(1536), model: 'm', dimensions: 384,
        source: 's', type: 'CONTEXT', summary: 'x' },
    ]);
    const { logger: spy, warns } = warnSpy();
    const metrics = new VectorRuntimeMetrics();
    const store = new KbVectorStore(adapter, spy, metrics);
    const candidates = await store.exactCandidates();
    expect(candidates.map((c) => c.entryId)).toEqual([9]);
    expect(metrics.snapshot().skipped.undecodable).toBe(2);
    expect(warns).toHaveLength(2);
    expect(warns[0].entry_id).toBe(7);
    expect(warns[0].reason).toBe('unexpected_byte_length');
    expect(warns[1].entry_id).toBe(8);
    expect(warns[1].reason).toBe('non_finite_component');
  });
});
