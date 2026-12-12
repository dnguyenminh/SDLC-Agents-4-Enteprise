/**
 * Unit tests for pg-sql-utils — placeholder translation (literal-safe),
 * INSERT target parsing, and identifier quoting (SQLi guard).
 */

import { describe, it, expect } from 'vitest';
import {
  parseInsertTarget, quoteIdentifier, restoreCamelCaseKeys, restoreCamelCaseRows, translatePlaceholders,
} from '../pg-sql-utils.js';

describe('translatePlaceholders', () => {
  it('replaces ? outside string literals', () => {
    expect(translatePlaceholders('INSERT INTO t (a, b) VALUES (?, ?)'))
      .toBe('INSERT INTO t (a, b) VALUES ($1, $2)');
  });

  it('keeps ? inside single-quoted literals', () => {
    expect(translatePlaceholders("UPDATE t SET note = 'a?b' WHERE id = ?"))
      .toBe("UPDATE t SET note = 'a?b' WHERE id = $1");
  });

  it("treats '' doubling as the literal escape and resumes translation after", () => {
    expect(translatePlaceholders("UPDATE t SET note = 'a?b''c?d' WHERE id = ?"))
      .toBe("UPDATE t SET note = 'a?b''c?d' WHERE id = $1");
  });

  it('leaves SQL without placeholders untouched', () => {
    expect(translatePlaceholders("SELECT 'what?' FROM t")).toBe("SELECT 'what?' FROM t");
  });
});

describe('restoreCamelCaseKeys / restoreCamelCaseRows', () => {
  it('restores camelCase aliases that Postgres lowercased (code_search regression)', () => {
    const sql = `SELECT s.name, s.kind, f.relative_path as filePath,
       s.start_line as startLine, s.end_line as endLine, s.doc_comment as docComment
     FROM symbols s JOIN files f ON s.file_id = f.id`;
    // What `pg` returns for unquoted camelCase aliases:
    const pgRow = {
      name: 'compute', kind: 'function', signature: 'compute(x)',
      filepath: 'src/a.ts', startline: 12, endline: 20, doccomment: 'math',
    };
    const restored = restoreCamelCaseKeys(pgRow, sql) as Record<string, unknown>;
    expect(restored.filePath).toBe('src/a.ts');
    expect(restored.startLine).toBe(12);
    expect(restored.endLine).toBe(20);
    expect(restored.docComment).toBe('math');
    // original lowercased keys remain (backward-compatible)
    expect(restored.filepath).toBe('src/a.ts');
  });

  it('does not touch snake_case aliases (no `as` match)', () => {
    const sql = 'SELECT f.relative_path as file_path, s.start_line as def_line FROM symbols s';
    const pgRow = { file_path: 'src/a.ts', def_line: 3 };
    const restored = restoreCamelCaseKeys(pgRow, sql) as Record<string, unknown>;
    expect(restored.file_path).toBe('src/a.ts');
    expect(restored.def_line).toBe(3);
    expect((restored as Record<string, unknown>).filePath).toBeUndefined();
  });

  it('leaves already-cased / plain lowercase columns alone', () => {
    const sql = 'SELECT id, tablename, filePath FROM t';
    const pgRow = { id: 1, tablename: 'users', filepath: 'x.ts' };
    const restored = restoreCamelCaseKeys(pgRow, sql) as Record<string, unknown>;
    expect(restored.id).toBe(1);
    expect(restored.tablename).toBe('users');
    expect(restored.filePath).toBe('x.ts'); // exact alias from SQL restored
  });

  it('does not clobber an exact camelCase key already present', () => {
    const sql = 'SELECT f.relative_path as filePath FROM t';
    const pgRow = { filepath: 'folded.ts', filePath: 'exact.ts' };
    const restored = restoreCamelCaseKeys(pgRow, sql) as Record<string, unknown>;
    expect(restored.filePath).toBe('exact.ts'); // exact key wins
  });

  it('maps over arrays and is idempotent', () => {
    const sql = 'SELECT f.relative_path as filePath, s.start_line as startLine FROM t';
    const rows = [{ filepath: 'a.ts', startline: 1 }, { filepath: 'b.ts', startline: 2 }];
    const once = restoreCamelCaseRows(rows, sql) as Array<Record<string, unknown>>;
    expect(once[0]!.filePath).toBe('a.ts');
    expect(once[1]!.startLine).toBe(2);
    // second pass is a no-op (exact key present → skip)
    const twice = restoreCamelCaseRows(once, sql) as Array<Record<string, unknown>>;
    expect(twice[0]!.filePath).toBe('a.ts');
    expect(twice[1]!.startLine).toBe(2);
  });

  it('handles null / non-object rows and absent sql gracefully', () => {
    expect(restoreCamelCaseKeys(null as never)).toBeNull();
    expect(restoreCamelCaseKeys(undefined as never)).toBeUndefined();
    const noSql = restoreCamelCaseKeys({ filepath: 'x' } as Record<string, unknown>);
    expect((noSql as Record<string, unknown>).filepath).toBe('x'); // no sql → untouched
  });
});

describe('parseInsertTarget', () => {
  it('parses a bare table name', () => {
    expect(parseInsertTarget('INSERT INTO users (name) VALUES (?)'))
      .toEqual({ key: 'users', schema: 'public', table: 'users' });
  });

  it('lowercases bare identifiers (PG semantics)', () => {
    expect(parseInsertTarget('INSERT INTO Files (path) VALUES (?)'))
      .toEqual({ key: 'files', schema: 'public', table: 'files' });
  });

  it('splits a bare schema-qualified name', () => {
    expect(parseInsertTarget('INSERT INTO app.files (path) VALUES (?)'))
      .toEqual({ key: 'app.files', schema: 'app', table: 'files' });
  });

  it('parses a quoted table name', () => {
    expect(parseInsertTarget('INSERT INTO "Users" (name) VALUES (?)'))
      .toEqual({ key: '"Users"', schema: 'public', table: 'Users' });
  });

  it('returns null for unparsable targets', () => {
    expect(parseInsertTarget('UPDATE t SET a = 1')).toBeNull();
    expect(parseInsertTarget('INSERT SELECT 1')).toBeNull();
  });
});

describe('quoteIdentifier', () => {
  it('quotes a safe plain name', () => {
    expect(quoteIdentifier('users')).toBe('"users"');
  });

  it('quotes a schema-qualified name', () => {
    expect(quoteIdentifier('app.files')).toBe('"app"."files"');
  });

  it('allows quoted identifiers with special characters', () => {
    expect(quoteIdentifier('"my-table"')).toBe('"my-table"');
  });

  it('rejects injection payloads', () => {
    expect(() => quoteIdentifier('users; DROP TABLE users')).toThrow('Unsafe table identifier');
    expect(() => quoteIdentifier('users"--')).toThrow('Unsafe table identifier');
    expect(() => quoteIdentifier('')).toThrow('Empty table identifier');
  });
});
