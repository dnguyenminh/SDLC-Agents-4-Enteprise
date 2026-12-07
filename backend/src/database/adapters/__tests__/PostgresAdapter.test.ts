/**
 * Unit tests for PostgresAdapter — lifecycle, parameter translation, RETURNING
 * handling and query results, all against a mocked pg Pool.
 *
 * BR-18 split: the transactions + metadata suite lives in
 * `PostgresAdapter.transactions.test.ts`; both share the adapter fixture.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makePostgresAdapter } from './helpers/postgres-adapter-fixture.js';

const pgMocks = vi.hoisted(() => ({
  pool: {
    query: vi.fn(),
    end: vi.fn().mockResolvedValue(undefined),
    connect: vi.fn(),
  },
}));

vi.mock('pg', () => ({
  Pool: vi.fn(function () {
    return pgMocks.pool;
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  pgMocks.pool.query.mockResolvedValue({ rows: [], rowCount: 0 });
});

afterEach(() => vi.clearAllMocks());

function makeAdapter() {
  return makePostgresAdapter();
}

describe('PostgresAdapter', () => {
  it('connects, reads the server version and reports status', async () => {
    pgMocks.pool.query.mockResolvedValue({ rows: [{ version: 'PostgreSQL 16.0' }], rowCount: 1 });
    const adapter = makeAdapter();
    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);
    expect(adapter.getEngine()).toBe('postgresql');
    expect(await adapter.getVersion()).toBe('PostgreSQL 16.0');
    const status = adapter.getStatus();
    expect(status.connected).toBe(true);
    expect(status.engine).toBe('postgresql');
    expect((status.details as { host: string }).host).toBe('localhost');
  });

  it('disconnect releases the pool', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    await adapter.disconnect();
    expect(pgMocks.pool.end).toHaveBeenCalled();
    expect(adapter.isConnected()).toBe(false);
  });

  it('runAsync appends RETURNING id for inserts and translates params', async () => {
    pgMocks.pool.query.mockResolvedValue({ rows: [{ id: 7 }], rowCount: 1 });
    const adapter = makeAdapter();
    await adapter.connect();
    const res = await adapter.runAsync('INSERT INTO users (name, email) VALUES (?, ?)', ['a', 'e']);
    expect(pgMocks.pool.query).toHaveBeenCalledWith('INSERT INTO users (name, email) VALUES ($1, $2) RETURNING id', ['a', 'e']);
    expect(res).toEqual({ changes: 1, lastInsertRowid: 7 });
  });

  it('runAsync skips RETURNING when the table has no id column — no poisoned connection', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query.mockResolvedValue({ rows: [], rowCount: 1 });
    const res = await adapter.runAsync('INSERT INTO settings (key) VALUES (?)', ['k']);
    const calls = pgMocks.pool.query.mock.calls.map((c) => c[0]);
    expect(calls.some((sql) => String(sql).includes('information_schema.columns'))).toBe(true);
    expect(calls).toContain('INSERT INTO settings (key) VALUES ($1)');
    expect(calls.some((sql) => String(sql).includes('RETURNING'))).toBe(false);
    expect(pgMocks.pool.connect).not.toHaveBeenCalled();
    expect(res).toEqual({ changes: 1, lastInsertRowid: 0 });
  });

  it('caches the id-column check per table', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query.mockResolvedValue({ rows: [{ id: 5 }], rowCount: 1 });
    await adapter.runAsync('INSERT INTO users (name) VALUES (?)', ['a']);
    await adapter.runAsync('INSERT INTO users (name) VALUES (?)', ['b']);
    const checkCalls = pgMocks.pool.query.mock.calls.filter((c) => String(c[0]).includes('information_schema.columns'));
    expect(checkCalls).toHaveLength(1);
  });

  it('runAsync defaults to plain INSERT when the id-column check fails', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query.mockRejectedValueOnce(new Error('permission denied'));
    pgMocks.pool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const res = await adapter.runAsync('INSERT INTO settings (key) VALUES (?)', ['k']);
    const calls = pgMocks.pool.query.mock.calls.map((c) => c[0]);
    expect(calls.some((sql) => String(sql).includes('RETURNING'))).toBe(false);
    expect(res).toEqual({ changes: 1, lastInsertRowid: 0 });
  });

  it('runAsync returns rowCount for non-insert statements', async () => {
    pgMocks.pool.query.mockResolvedValue({ rows: [], rowCount: 3 });
    const adapter = makeAdapter();
    await adapter.connect();
    const res = await adapter.runAsync('UPDATE users SET email = ? WHERE id = ?', ['e', 1]);
    expect(pgMocks.pool.query).toHaveBeenCalledWith('UPDATE users SET email = $1 WHERE id = $2', ['e', 1]);
    expect(res).toEqual({ changes: 3, lastInsertRowid: 0 });
  });

  it('execAsync runs raw SQL without parameter translation', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    await adapter.execAsync('CREATE TABLE t (id SERIAL PRIMARY KEY)');
    expect(pgMocks.pool.query).toHaveBeenCalledWith('CREATE TABLE t (id SERIAL PRIMARY KEY)');
  });

  it('getAsync and allAsync return queried rows', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query.mockResolvedValue({ rows: [{ id: 1, name: 'a' }], rowCount: 1 });
    expect(await adapter.getAsync('SELECT * FROM users WHERE id = ?', [1])).toEqual({ id: 1, name: 'a' });
    expect(pgMocks.pool.query).toHaveBeenLastCalledWith('SELECT * FROM users WHERE id = $1', [1]);
    pgMocks.pool.query.mockResolvedValue({ rows: [{ id: 1 }, { id: 2 }], rowCount: 2 });
    expect(await adapter.allAsync('SELECT id FROM users')).toHaveLength(2);
  });

  it('allAsync restores camelCase aliases that Postgres lowercases (code_search regression)', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    // What pg returns for `SELECT f.relative_path AS filePath, s.start_line AS startLine`:
    pgMocks.pool.query.mockResolvedValue({
      rows: [{ name: 'compute', kind: 'function', filepath: 'src/a.ts', startline: 12 }],
      rowCount: 1,
    });
    const rows = (await adapter.allAsync(
      'SELECT s.name, s.kind, f.relative_path as filePath, s.start_line as startLine FROM symbols s',
    )) as Array<Record<string, unknown>>;
    expect(rows[0]!.filePath).toBe('src/a.ts');
    expect(rows[0]!.startLine).toBe(12);
  });
});
