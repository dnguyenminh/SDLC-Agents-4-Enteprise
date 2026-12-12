/**
 * Unit tests for PostgresAdapter — transactions, metadata and the sync stubs.
 *
 * BR-18 split: the lifecycle/query suite lives in `PostgresAdapter.test.ts`;
 * both share the adapter fixture.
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

let client: { query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.clearAllMocks();
  client = {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: vi.fn(),
  };
  pgMocks.pool.query.mockResolvedValue({ rows: [], rowCount: 0 });
  pgMocks.pool.connect.mockResolvedValue(client);
});

afterEach(() => vi.clearAllMocks());

function makeAdapter() {
  return makePostgresAdapter();
}

describe('PostgresAdapter — transactions + metadata', () => {
  it('runAsync inside a transaction skips RETURNING for id-less tables and still commits', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    client.query.mockResolvedValue({ rows: [], rowCount: 1 });
    const result = await adapter.transactionAsync(() => adapter.runAsync('INSERT INTO settings (key) VALUES (?)', ['k']));
    expect(result).toEqual({ changes: 1, lastInsertRowid: 0 });
    const clientSql = client.query.mock.calls.map((c) => c[0]);
    expect(clientSql[0]).toBe('BEGIN');
    expect(clientSql.some((sql) => String(sql).includes('information_schema.columns'))).toBe(true);
    expect(clientSql.some((sql) => String(sql).includes('INSERT INTO settings (key) VALUES ($1)'))).toBe(true);
    expect(clientSql).toContain('COMMIT');
    expect(clientSql).not.toContain('ROLLBACK');
  });

  it('transactionAsync commits successful work and scopes queries to the client', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query.mockResolvedValue({ rows: [], rowCount: 0 });
    client.query.mockResolvedValue({ rows: [], rowCount: 0 });
    const result = await adapter.transactionAsync(async () => {
      await adapter.runAsync('INSERT INTO t (id) VALUES (?)', [1]);
      return 'committed';
    });
    expect(result).toBe('committed');
    const clientSql = client.query.mock.calls.map((c) => c[0]);
    expect(clientSql[0]).toBe('BEGIN');
    expect(clientSql.some((sql) => String(sql).includes('INSERT INTO t (id) VALUES ($1)'))).toBe(true);
    expect(clientSql.some((sql) => String(sql).includes('COMMIT'))).toBe(true);
  });

  it('transactionAsync rolls back when the fn throws', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    await expect(adapter.transactionAsync(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(client.query.mock.calls.map((c) => c[0])).toContain('ROLLBACK');
  });

  it('getTableNames and getRowCount query pg metadata', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    pgMocks.pool.query
      .mockResolvedValueOnce({ rows: [{ tablename: 'users' }, { tablename: 'files' }], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [{ cnt: '42' }], rowCount: 1 });
    expect(await adapter.getTableNames()).toEqual(['users', 'files']);
    expect(await adapter.getRowCount('users')).toBe(42);
  });

  it('getRowCount rejects unsafe table identifiers', async () => {
    const adapter = makeAdapter();
    await adapter.connect();
    await expect(adapter.getRowCount('users; DROP TABLE users')).rejects.toThrow('Unsafe table identifier');
    expect(pgMocks.pool.query).not.toHaveBeenCalledWith(expect.stringContaining('DROP TABLE'));
  });

  it('sync stubs throw to force async usage', async () => {
    const adapter = makeAdapter();
    expect(() => adapter.run('SELECT 1')).toThrow('Use runAsync');
    expect(() => adapter.get('SELECT 1')).toThrow('Use getAsync');
    expect(() => adapter.all('SELECT 1')).toThrow('Use allAsync');
    expect(() => adapter.exec('SELECT 1')).toThrow('Use execAsync');
    expect(() => adapter.transaction(() => 1)).toThrow('Use transactionAsync');
    expect(() => adapter.prepare('SELECT 1')).toThrow('Use async methods');
  });
});
