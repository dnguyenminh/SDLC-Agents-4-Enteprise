/**
 * P1 — the SQL contract of the quarantined live write — SA4E-467.
 *
 * The `embedding` column belongs to the statement whenever the SCHEMA has it:
 * a quarantined write (`needs_reindex = true`) passes NULL for it ⇒ the
 * `ON CONFLICT (entry_id) DO UPDATE` carries `embedding = excluded.embedding`
 * ⇒ the stale ONNX value of an existing row is CLEARED (V-1b / G-1).
 *
 * The REAL PostgreSQL evidence is in `vector-writer-pgvector-null.it.test.ts`;
 * this file pins the generated statement (the column, the NULL parameter and
 * the conflict clause) with a fake runner.
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { persistLiveEmbedding, resetEmbeddingColumnProbe } from '../vector-writer.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** A fake adapter that records the statements it receives. */
function fakeAdapter(options: { hasEmbedding?: boolean } = {}) {
  const executed: Array<{ sql: string; params: unknown[] }> = [];
  const adapter = {
    getEngine: () => 'postgresql',
    runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      executed.push({ sql, params });
      return { changes: 1, lastInsertRowid: 1 };
    }),
    getAsync: vi.fn(async () => undefined),
    allAsync: vi.fn(async (sql: string) => {
      if (sql.includes('information_schema.columns')) {
        return options.hasEmbedding === false ? [] : [{ column_name: 'embedding' }];
      }
      // The model-space guard reads the distinct models of the corpus (empty).
      return [];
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

describe('SA4E-467 P1 — the `embedding` column is part of the statement', () => {
  it('a quarantined write carries the column with NULL (the stale value is cleared)', async () => {
    const { adapter, executed } = fakeAdapter();
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: [0.1, 0.2, 0.3], modelId: MODEL, text: 'a summary',
    });
    const { sql, params } = executed[0];
    expect(sql).toContain('embedding');
    expect(sql).toContain('embedding = excluded.embedding');
    expect(sql).toContain('?::vector');
    // The `embedding` parameter is the NULL that clears the stale value.
    expect(params[2]).toBeNull();
    expect(params).toContain(true);
  });

  it('a comparable write still carries the pgvector literal', async () => {
    const { adapter, executed } = fakeAdapter();
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: onnxVector(), modelId: MODEL, text: 'a summary',
    });
    const { sql, params } = executed[0];
    expect(sql).toContain('embedding = excluded.embedding');
    expect(typeof params[2]).toBe('string');
    expect(params[2]).toMatch(/^\[/);
  });

  it('the column is omitted when the schema has none (the pre-migration state)', async () => {
    const { adapter, executed } = fakeAdapter({ hasEmbedding: false });
    resetEmbeddingColumnProbe(adapter);
    await persistLiveEmbedding(adapter, logger, {
      entryId: 7, vector: [0.1, 0.2, 0.3], modelId: MODEL, text: 'a summary',
    });
    expect(executed[0].sql).not.toContain('embedding');
  });
});
