/**
 * SA4E-445 v2.11 — regression for the `get_module_context` Tier-1 BLOCKER.
 *
 * A module is a PATH, not a full-text query. `searchCode` goes through the FTS5
 * `symbols_fts` table, which indexes ONLY name/signature/doc_comment/kind — the
 * file path is not indexed, and `sanitizeFtsQuery()` AND-s the path tokens.
 * Consequently the original Tier 1 (`searchCode(modulePath)`) ALWAYS returned an
 * empty locate list, so the model never received a symbol map.
 *
 * These tests run against a REAL in-memory SQLite database (with the FTS table
 * and its sync trigger), so the "FTS returns nothing" claim is proven rather
 * than assumed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { QueryLayer } from '../query-layer.js';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';

const PID = 'proj_aaaa';
const OTHER = 'proj_bbbb';

const SCHEMA = `
CREATE TABLE files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL, relative_path TEXT NOT NULL, language TEXT NOT NULL,
  module TEXT, content_hash TEXT NOT NULL, size_bytes INTEGER NOT NULL,
  last_indexed TEXT NOT NULL DEFAULT (datetime('now')), line_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(project_id, path)
);
CREATE TABLE symbols (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL DEFAULT '',
  file_id INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, signature TEXT,
  start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, parent_symbol TEXT,
  visibility TEXT, doc_comment TEXT
);
CREATE VIRTUAL TABLE symbols_fts USING fts5(name, signature, doc_comment, kind, content=symbols, content_rowid=id, tokenize='porter unicode61');
CREATE TRIGGER symbols_ai AFTER INSERT ON symbols BEGIN
  INSERT INTO symbols_fts(rowid, name, signature, doc_comment, kind) VALUES (new.id, new.name, new.signature, new.doc_comment, new.kind);
END;
`;

function addFile(adapter: SqliteAdapter, pid: string, rel: string): number {
  const res = adapter.run(
    `INSERT INTO files (project_id, path, relative_path, language, module, content_hash, size_bytes, line_count)
     VALUES (?, ?, ?, 'typescript', NULL, 'h', 100, 10)`,
    [pid, `/${pid}/${rel}`, rel],
  );
  return Number(res.lastInsertRowid);
}

function addSymbol(adapter: SqliteAdapter, pid: string, fileId: number, name: string, kind: string, line: number): void {
  adapter.run(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line)
     VALUES (?, ?, ?, ?, 'sig', ?, ?)`,
    [pid, fileId, name, kind, line, line + 4],
  );
}

describe('SA4E-445 v2.11 findSymbolsByPathPrefix', () => {
  let adapter: SqliteAdapter;
  let ql: QueryLayer;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(SCHEMA);
    // The module under test.
    const svc = addFile(adapter, PID, 'backend/src/admin/user.service.ts');
    addSymbol(adapter, PID, svc, 'list', 'method', 12);
    addSymbol(adapter, PID, svc, 'UserService', 'class', 9);
    // Same prefix but a DIFFERENT directory — must never match.
    const sibling = addFile(adapter, PID, 'backend/src/adminx/impostor.ts');
    addSymbol(adapter, PID, sibling, 'Impostor', 'class', 1);
    // Same path, another tenant — must never leak.
    const other = addFile(adapter, OTHER, 'backend/src/admin/other.service.ts');
    addSymbol(adapter, OTHER, other, 'OtherService', 'class', 3);
    ql = new QueryLayer(adapter);
  });

  afterEach(async () => {
    if (adapter.isConnected()) await adapter.disconnect();
  });

  it('PROVES the blocker: the FTS text search cannot locate a module path', async () => {
    // 'backend/src/admin' sanitizes to "backend src admin" — three tokens AND-ed
    // over name/signature/doc_comment/kind, none of which contain the path.
    expect(await ql.searchCode(PID, 'backend/src/admin')).toEqual([]);
    const rows = await ql.findSymbolsByPathPrefix(PID, 'backend/src/admin');
    expect(rows.map((r) => r.name).sort()).toEqual(['UserService', 'list']);
  });

  it('does not match a sibling directory that merely shares the prefix', async () => {
    const rows = await ql.findSymbolsByPathPrefix(PID, 'backend/src/admin');
    expect(rows.some((r) => r.name === 'Impostor')).toBe(false);
  });

  it('matches an exact file path as well as the directory prefix', async () => {
    const rows = await ql.findSymbolsByPathPrefix(PID, 'backend/src/admin/user.service.ts');
    expect(rows.map((r) => r.name).sort()).toEqual(['UserService', 'list']);
  });

  it('orders API-surface symbols first (class before method) and returns line numbers', async () => {
    const rows = await ql.findSymbolsByPathPrefix(PID, 'backend/src/admin');
    expect(rows[0].name).toBe('UserService');
    expect(rows[0].startLine).toBe(9);
    expect(rows[1].startLine).toBe(12);
  });

  it('is tenant-scoped (no cross-project leak)', async () => {
    const rows = await ql.findSymbolsByPathPrefix(PID, 'backend/src/admin');
    expect(rows.some((r) => r.name === 'OtherService')).toBe(false);
  });

  it('fails CLOSED without a project context', async () => {
    expect(await ql.findSymbolsByPathPrefix(undefined, 'backend/src/admin')).toEqual([]);
  });

  it('treats LIKE wildcards in the input literally (no pattern injection)', async () => {
    // '%' must not turn into a wildcard that matches the whole corpus.
    expect(await ql.findSymbolsByPathPrefix(PID, '%')).toEqual([]);
    expect(await ql.findSymbolsByPathPrefix(PID, '_')).toEqual([]);
    expect(await ql.findSymbolsByPathPrefix(PID, '')).toEqual([]);
  });
});
