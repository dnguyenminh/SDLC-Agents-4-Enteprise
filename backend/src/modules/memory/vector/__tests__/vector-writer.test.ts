/**
 * The live embedding writer — SA4E-467 unit tests (TDD §13.6 / §4.6.2).
 *
 * The writer is the SOLE writer of `knowledge_vectors` for live embeddings.
 * Its two invariants are asserted here:
 *   1. a hash-backend vector never reaches the pgvector column;
 *   2. a dimension other than 384 is quarantined (embedding = NULL,
 *      needs_reindex = true) instead of failing the whole write.
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import {
  deriveLiveProvenance,
  persistLiveEmbedding,
  resetEmbeddingColumnProbe,
} from '../vector-writer.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** A fake adapter that records the statements it receives. */
function fakeAdapter(options: {
  engine?: 'sqlite' | 'postgresql';
  hasEmbedding?: boolean;
  corpusModels?: string[];
} = {}) {
  const executed: Array<{ sql: string; params: unknown[] }> = [];
  const adapter = {
    getEngine: () => options.engine ?? 'postgresql',
    runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      executed.push({ sql, params });
      return { changes: 1, lastInsertRowid: 1 };
    }),
    getAsync: vi.fn(async () => undefined),
    allAsync: vi.fn(async (sql: string) => {
      if (sql.includes('information_schema.columns')) {
        return options.hasEmbedding === false ? [] : [{ column_name: 'embedding' }];
      }
      // The model-space guard reads the distinct models of the searchable corpus.
      return (options.corpusModels ?? []).map((model) => ({ model }));
    }),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, executed };
}

/** A 384-dim vector. */
function onnxVector(): number[] {
  return new Array(384).fill(0).map((_, i) => Math.sin(i * 0.01));
}

describe('SA4E-467 deriveLiveProvenance', () => {
  it('marks an ONNX vector of 384 dims as comparable', () => {
    const provenance = deriveLiveProvenance({
      entryId: 1, vector: onnxVector(), modelId: MODEL, text: 'a b',
    });
    expect(provenance.backendKind).toBe('onnx');
    expect(provenance.needsReindex).toBe(false);
    expect(provenance.provenanceSource).toBe('live_onnx');
    expect(provenance.provenanceConfidence).toBe('measured');
    expect(provenance.contentHash).toHaveLength(64);
  });

  it('quarantines a hash-backend vector', () => {
    const provenance = deriveLiveProvenance({
      entryId: 1, vector: onnxVector(), modelId: 'sin-hash-fallback', text: 'a b',
    });
    expect(provenance.backendKind).toBe('hash');
    expect(provenance.needsReindex).toBe(true);
    expect(provenance.provenanceSource).toBe('live_hash');
  });

  it('quarantines a vector whose dimension is not 384', () => {
    const provenance = deriveLiveProvenance({
      entryId: 1, vector: [0.1, 0.2, 0.3], modelId: MODEL, text: 'a b',
    });
    expect(provenance.needsReindex).toBe(true);
    expect(provenance.dimensions).toBe(3);
  });

  it('W-4 — quarantines EVERY model other than the active one (not only the hash)', () => {
    const provenance = deriveLiveProvenance({
      entryId: 1, vector: onnxVector(), modelId: 'other/model-v1', text: 'a b',
    }, MODEL);
    expect(provenance.needsReindex).toBe(true);
    expect(provenance.backendKind).toBe('onnx');
    expect(provenance.model).toBe('other/model-v1');
  });

  it('W-4 — keeps a vector of the active model comparable', () => {
    const provenance = deriveLiveProvenance({
      entryId: 1, vector: onnxVector(), modelId: MODEL, text: 'a b',
    }, MODEL);
    expect(provenance.needsReindex).toBe(false);
  });
});

describe('SA4E-467 persistLiveEmbedding', () => {
  it('writes the pgvector literal for an ONNX vector', async () => {
    const { adapter, executed } = fakeAdapter();
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    });
    expect(executed).toHaveLength(1);
    expect(executed[0].sql).toContain('embedding');
    expect(executed[0].params.some((p) => typeof p === 'string' && p.startsWith('['))).toBe(true);
    expect(executed[0].params).toContain(false);
  });

  it('writes embedding = NULL for a hash vector (it never pollutes the ONNX space)', async () => {
    const { adapter, executed } = fakeAdapter();
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: 'sin-hash-fallback', text: 'summary content',
    });
    const params = executed[0].params;
    expect(params).toContain(null);
    expect(params).toContain(true);
    expect(params).toContain('hash');
  });

  it('omits the embedding column when the schema has none (the pre-migration state)', async () => {
    const { adapter, executed } = fakeAdapter({ hasEmbedding: false });
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    });
    expect(executed[0].sql).not.toContain('embedding');
  });

  it('upserts on the entry_id conflict target', async () => {
    const { adapter, executed } = fakeAdapter();
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    });
    expect(executed[0].sql).toContain('ON CONFLICT(entry_id) DO UPDATE');
  });

  it('G-2 (c) — refuses a model that differs from the corpus (ZERO write)', async () => {
    const { adapter, executed } = fakeAdapter({ corpusModels: ['other/model-v1'] });
    resetEmbeddingColumnProbe(adapter);
    await expect(persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    })).rejects.toMatchObject({ code: 'KB_VECTOR_MODEL_MISMATCH' });
    expect(executed).toHaveLength(0);
  });

  it('G-2 (c) — writes when the corpus holds the same model', async () => {
    const { adapter, executed } = fakeAdapter({ corpusModels: [MODEL] });
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    });
    expect(executed).toHaveLength(1);
  });
});
