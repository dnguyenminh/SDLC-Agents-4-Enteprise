/**
 * The scripted stub adapter of the KB vector stats tests — SA4E-467.
 *
 * The stats payload reads many small aggregates; the stub answers each SQL
 * SHAPE (never the exact SQL) so the test stays readable. It lives in its own
 * module to keep the test file inside the 200-line budget.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The scripted answers of the stub adapter. */
export interface StubAnswers {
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
  /** The pgvector literal of one row (the ANN probe sample). */
  sampleEmbedding?: string;
  /** The current database of the connection. */
  database?: string;
  /** The quarantined rows of the corpus (the DB-derived `skipped` fallback). */
  quarantined?: number;
}

/** A stub adapter with a scripted answer per SQL shape. */
export function stubAdapter(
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
      if (sql.includes('current_database')) return { db: answers.database ?? 'sa4e_db_uat' } as never;
      if (sql.includes('needs_reindex = TRUE OR backend_kind')) {
        return { c: answers.quarantined ?? 0 } as never;
      }
      if (sql.includes('embedding::text')) {
        return { embedding: answers.sampleEmbedding ?? '[0.1]' } as never;
      }
      if (sql.includes('information_schema.columns')) {
        return { cnt: (answers.postgresColumns ?? []).includes('embedding') ? 1 : 0 } as never;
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
