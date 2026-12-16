/**
 * SA4E-467 — the unit tests of the KB vector stats payload (TDD §6.1).
 *
 * The payload is engine-aware: the pgvector `embedding` column is
 * PostgreSQL-only (TDD §4.4 D-3) ⇒ the SQLite variant searches the BLOB
 * `vector` column and reports a structurally-0 hash count.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { buildStats } from '../kb-vector-stats.js';
import { readDriftArtefact } from '../kb-vector-drift-artefact.js';

/** The scripted answers of the stub adapter. */
interface StubAnswers {
  /** The columns of the SQLite tables (`pragma_table_info`). */
  sqliteColumns?: string[];
  /** The pgvector extension version. */
  pgvectorVersion?: string;
  /** The HNSW index definition. */
  indexDef?: string;
  /** The aggregate counters of `knowledge_vectors`. */
  counters?: Record<string, number>;
  /** The group-by rows per column. */
  groups?: Record<string, Array<{ key: string | null; cnt: number }>>;
  /** The legacy `knowledge_entries` counter. */
  legacyWithVector?: number;
  /** The columns that exist on PostgreSQL. */
  postgresColumns?: string[];
}

/** A stub adapter with a scripted answer per SQL shape. */
function stubAdapter(
  engine: 'postgresql' | 'sqlite',
  answers: StubAnswers,
): DatabaseAdapter {
  return {
    getEngine: () => engine,
    isConnected: () => true,
    runAsync: async () => ({ changes: 0, lastInsertRowid: 0 }),
    getAsync: async (sql: string) => {
      if (sql.includes('pg_extension')) return { extversion: answers.pgvectorVersion } as never;
      if (sql.includes('pg_indexes')) return { indexdef: answers.indexDef } as never;
      if (sql.includes('information_schema.columns')) {
        const wanted = /column_name = \?/.test(sql) ? 'embedding' : 'embedding';
        return { cnt: (answers.postgresColumns ?? []).includes(wanted) ? 1 : 0 } as never;
      }
      if (sql.includes('total_rows')) return answers.counters as never;
      if (sql.includes('with_vector')) return { with_vector: answers.legacyWithVector ?? 0 } as never;
      return undefined as never;
    },
    allAsync: async (sql: string) => {
      const group = /SELECT\s+(\w+)\s+AS\s+key/.exec(sql);
      if (group) return (answers.groups?.[group[1]] ?? []) as never;
      if (sql.includes('pragma_table_info')) {
        return (answers.sqliteColumns ?? []).map((name) => ({ name })) as never;
      }
      return [] as never;
    },
    execAsync: async () => undefined,
    transactionAsync: async <T>(fn: () => Promise<T>) => fn(),
  } as unknown as DatabaseAdapter;
}

describe('SA4E-467 the KB vector stats payload', () => {
  it('counts the distinct models of the SEARCHABLE corpus only', async () => {
    const db = stubAdapter('postgresql', {
      postgresColumns: ['embedding'],
      pgvectorVersion: '0.8.2',
      indexDef: 'CREATE INDEX idx_kv_embedding_hnsw USING hnsw (embedding vector_cosine_ops)',
      counters: {
        total_rows: 2591, with_embedding: 2010, with_bytea: 2591, stale: 581,
        distinct_models: 1, hash_in_onnx: 0,
      },
      groups: {
        model: [{ key: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', cnt: 2010 }],
        backend_kind: [{ key: 'onnx', cnt: 2010 }, { key: 'hash', cnt: 581 }],
        provenance_source: [
          { key: 'legacy_bytea_converted', cnt: 2010 },
          { key: 'legacy_bytea_hash_space', cnt: 581 },
        ],
      },
      legacyWithVector: 2591,
    });
    const stats = await buildStats(db) as any;
    expect(stats.engine).toBe('postgresql');
    expect(stats.pgvector.installed).toBe(true);
    expect(stats.pgvector.extversion).toBe('0.8.2');
    expect(stats.annIndex.present).toBe(true);
    expect(stats.annIndex.parameters).toEqual({ m: 16, ef_construction: 64 });
    expect(stats.vectors.totalRows).toBe(2591);
    expect(stats.vectors.withEmbedding).toBe(2010);
    expect(stats.vectors.staleNeedsReindex).toBe(581);
    expect(stats.distinctModels).toBe(1);
    expect(stats.hashRowsInOnnxColumn).toBe(0);
    expect(stats.legacyPool.knowledgeEntriesWithVector).toBe(2591);
    expect(stats.legacyPool.migrated).toBe(2010);
    expect(stats.legacyPool.skipped).toBe(581);
  });

  it('degrades to the BLOB source on SQLite (no pgvector column)', async () => {
    const db = stubAdapter('sqlite', {
      sqliteColumns: ['vector', 'model'],
      counters: {
        total_rows: 5, with_embedding: 5, with_bytea: 5, stale: 2,
        distinct_models: 1, hash_in_onnx: 0,
      },
      groups: { model: [{ key: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', cnt: 5 }] },
      legacyWithVector: 5,
    });
    const stats = await buildStats(db) as any;
    expect(stats.engine).toBe('sqlite');
    expect(stats.pgvector.installed).toBe(false);
    expect(stats.annIndex.present).toBe(false);
    expect(stats.vectors.withEmbedding).toBe(5);
    expect(stats.hashRowsInOnnxColumn).toBe(0);
  });

  it('never presents an unmeasured drift metric as a number', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-drift-'));
    const artefact = readDriftArtefact(dir);
    expect(artefact.measured).toBe(false);
    expect(artefact.drifted).toBeNull();
    expect(artefact.driftedRate).toBeNull();
    expect(artefact.population).toBeNull();
  });

  it('serves the stored drift measurement when it exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-drift-'));
    fs.writeFileSync(path.join(dir, 'kb-vector-drift.json'), JSON.stringify({
      measured: true, population: 2010, drifted: 839, driftedRate: 0.4174,
    }), 'utf8');
    const artefact = readDriftArtefact(dir);
    expect(artefact.measured).toBe(true);
    expect(artefact.drifted).toBe(839);
    expect(artefact.driftedRate).toBe(0.4174);
  });
});
