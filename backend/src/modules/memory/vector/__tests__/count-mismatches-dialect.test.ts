/**
 * P2 — `countMismatches` runs a PostgreSQL-only query on EVERY dialect.
 *
 * `COUNT(*) FILTER (...)` does not exist in SQLite ⇒ the count query THREW
 * on the SQLite dialect (the `KbVectorStore` supports it — TDD §4.2 / §4.4).
 * The SQLite schema has NO `embedding` column ⇒ no row can carry one ⇒ both
 * counters are genuinely zero there.
 *
 * The SQLite case runs on a REAL in-memory SQLite adapter (sql.js) ⇒ the
 * pre-fix code really throws there (`no such function: FILTER`); the
 * PostgreSQL case pins the unchanged behaviour.
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { KbVectorStore } from '../vector-store.js';

const logger = pino({ level: 'silent' });

/** The SQLite schema of `knowledge_vectors` — NO `embedding` column (TDD §4.4). */
const SQLITE_SCHEMA = `
CREATE TABLE knowledge_vectors (
  entry_id INTEGER NOT NULL,
  vector BLOB,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  content_hash TEXT NOT NULL DEFAULT '',
  source TEXT,
  backend_kind TEXT NOT NULL DEFAULT 'onnx',
  needs_reindex INTEGER NOT NULL DEFAULT 0,
  provenance_source TEXT,
  provenance_confidence TEXT
);
`;

/** A fake PostgreSQL adapter that records the statements it receives. */
function fakePostgres(rows: unknown[] = []) {
  const captured: Array<{ sql: string; params: unknown[] }> = [];
  const adapter = {
    getEngine: () => 'postgresql',
    runAsync: vi.fn(async () => ({ changes: 1, lastInsertRowid: 1 })),
    getAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      captured.push({ sql, params });
      return rows[0];
    }),
    allAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
      captured.push({ sql, params });
      return rows;
    }),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, captured };
}

describe('SA4E-467 P2 — `countMismatches` is dialect-safe', () => {
  it('returns zero counters on a REAL SQLite adapter (no throw)', async () => {
    const adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(SQLITE_SCHEMA);
    try {
      const store = new KbVectorStore(adapter, logger);
      await expect(store.countMismatches('m', 384)).resolves.toEqual({ dimension: 0, model: 0 });
    } finally {
      await adapter.disconnect();
    }
  });

  it('keeps the PostgreSQL behaviour unchanged', async () => {
    const { adapter, captured } = fakePostgres([{ dimension: 3, model: 7 }]);
    const store = new KbVectorStore(adapter, logger);
    await expect(store.countMismatches('m', 384)).resolves.toEqual({ dimension: 3, model: 7 });
    expect(captured).toHaveLength(1);
    expect(captured[0].sql).toContain('COUNT(*) FILTER');
  });
});
