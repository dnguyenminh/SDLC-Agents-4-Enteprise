/**
 * SA4E-468 D34 — the feature-detect of the dialect layer MUST be schema-aware.
 *
 * TDD §7.3.4: "every feature-detect MUST be bound to the current schema …
 * if the schema cannot be determined, the column MUST be treated as MISSING
 * ⇒ fail closed".
 *
 * Two layers:
 *  1. the SQL CONTRACT — the exact strings the helper emits;
 *  2. the EXECUTION of the emitted SQL against a real SQL engine — the
 *     `information_schema` catalog is the DATA under test, the SQL is real.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { DialectHelper } from '../DialectHelper.js';

const pg = new DialectHelper('postgresql');
const sqlite = new DialectHelper('sqlite');
const mysql = new DialectHelper('mysql');

/** The rows of the first result set — `[]` when the query matched no row. */
function rowsOf(db: any, sql: string): unknown[][] {
  return db.selectArrays(sql) as unknown[][];
}

describe('DialectHelper — the feature-detect SQL (SA4E-468 D34)', () => {
  it('PG columnExistsQuery binds the detect to the CURRENT schema', () => {
    const sql = pg.columnExistsQuery('pending_tasks');
    expect(sql).toContain('table_schema = current_schema()');
    expect(sql).toContain("table_name = 'pending_tasks'");
  });

  it('PG tableExistsQuery binds the detect to the CURRENT schema', () => {
    const sql = pg.tableExistsQuery('pending_tasks');
    expect(sql).toContain('table_schema = current_schema()');
    expect(sql).toContain("table_name = 'pending_tasks'");
  });

  it('SQLite columnExistsQuery is UNCHANGED', () => {
    expect(sqlite.columnExistsQuery('pending_tasks')).toBe("PRAGMA table_info('pending_tasks')");
  });

  it('SQLite tableExistsQuery is UNCHANGED', () => {
    expect(sqlite.tableExistsQuery('pending_tasks')).toBe(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='pending_tasks'");
  });

  it('the MySQL detect is schema-aware too (DATABASE() is its current schema)', () => {
    expect(mysql.columnExistsQuery('pending_tasks')).toContain('table_schema = DATABASE()');
    expect(mysql.tableExistsQuery('pending_tasks')).toContain('table_schema = DATABASE()');
  });

  it('the detect has NO schema-blind fallback (fail closed, never a widening)', () => {
    const sqls = [pg.columnExistsQuery('t'), pg.tableExistsQuery('t'), mysql.columnExistsQuery('t')];
    for (const sql of sqls) {
      expect(sql).not.toMatch(/COALESCE/i);
      expect(sql).not.toMatch(/IS NOT DISTINCT FROM/i);
      expect(sql).not.toMatch(/OR\s+table_schema/i);
      expect(sql).not.toMatch(/table_schema\s*<>/i);
    }
  });
});

describe('DialectHelper — the emitted SQL against a real SQL engine (SA4E-468 D34)', () => {
  let db: any;
  let currentSchema: string | null = 'fixture';

  beforeAll(async () => {
    const sqlite3 = await sqlite3InitModule();
    db = new sqlite3.oo1.DB(':memory:');
    db.exec("ATTACH DATABASE ':memory:' AS information_schema");
    db.exec('CREATE TABLE information_schema.columns (table_schema TEXT, table_name TEXT, column_name TEXT)');
    db.exec('CREATE TABLE information_schema.tables (table_schema TEXT, table_name TEXT)');
    db.createFunction('current_schema', () => currentSchema);
    // TWO schemas carry a `pending_tasks` — the false-positive source (D34-3):
    // the schema-blind detect saw the `public` columns and reported a column
    // that the current schema does NOT have.
    db.exec(
      "INSERT INTO information_schema.columns VALUES "
      + "('public','pending_tasks','dead_lettered_at'),('public','pending_tasks','content_hash'),"
      + "('fixture','pending_tasks','id')");
    db.exec(
      "INSERT INTO information_schema.tables VALUES "
      + "('public','pending_tasks'),('fixture','pending_tasks')");
  });

  afterAll(() => { db?.close(); });

  it('the PG column detect returns ONLY the columns of the current schema', () => {
    currentSchema = 'fixture';
    const rows = rowsOf(db, pg.columnExistsQuery('pending_tasks'));
    expect(rows.map((row) => row[0])).toEqual(['id']);
  });

  it('the PG table detect returns ONLY the tables of the current schema', () => {
    currentSchema = 'fixture';
    const rows = rowsOf(db, pg.tableExistsQuery('pending_tasks'));
    expect(rows).toHaveLength(1);
  });

  it('an UNDETERMINED schema matches NO row ⇒ the feature is MISSING (fail closed)', () => {
    currentSchema = null;
    expect(rowsOf(db, pg.columnExistsQuery('pending_tasks'))).toEqual([]);
    expect(rowsOf(db, pg.tableExistsQuery('pending_tasks'))).toEqual([]);
  });
});
