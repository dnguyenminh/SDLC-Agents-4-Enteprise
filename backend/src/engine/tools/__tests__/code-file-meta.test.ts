/**
 * SA4E-445 — code_file_meta thin tool tests.
 * Registration + JSON envelope + tenant fail-closed + path normalisation.
 */
import { describe, it, expect, vi } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SCHEMA_V1 } from '../../db/schema.js';
import { registerCodeFileMeta, handleCodeFileMeta, CODE_FILE_META_TOOL_DEFINITION } from '../code-file-meta.js';

function register() {
  const server = { tool: vi.fn() };
  const adapter = { getAsync: vi.fn(async () => undefined) };
  registerCodeFileMeta(server as never, adapter as never);
  const [name, , schema, handler] = (server.tool as ReturnType<typeof vi.fn>).mock.calls[0];
  return { name, schema, handler, adapter };
}

describe('code_file_meta (SA4E-445 thin tool)', () => {
  it('registers with the input schema (file_path + __projectId)', () => {
    const { name, schema } = register();
    expect(name).toBe('code_file_meta');
    expect(schema.file_path).toBeDefined();
    expect(schema.__projectId).toBeDefined();
    expect(CODE_FILE_META_TOOL_DEFINITION.inputSchema.required).toEqual(['file_path']);
  });

  it('emits a compact JSON envelope with the indexed hash when found', async () => {
    const { handler, adapter } = register();
    (adapter.getAsync as ReturnType<typeof vi.fn>).mockResolvedValue({ content_hash: 'abc123', line_count: 42 });
    const out = await handler({ file_path: 'src/a.ts', __projectId: 'p1' });
    const parsed = JSON.parse(out.content[0].text);
    expect(parsed).toEqual({ found: true, content_hash: 'abc123', line_count: 42 });
    const [, params] = (adapter.getAsync as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(params).toContain('p1');
    expect(params).toContain('src/a.ts');
  });

  it('returns found:false when the file is not indexed', async () => {
    const { handler, adapter } = register();
    (adapter.getAsync as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const out = await handler({ file_path: 'src/missing.ts', __projectId: 'p1' });
    expect(JSON.parse(out.content[0].text)).toEqual({ found: false, content_hash: null, line_count: null });
  });

  it('is fail-closed without a project id (1=0 ⇒ no rows)', async () => {
    const { handler, adapter } = register();
    (adapter.getAsync as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const out = await handler({ file_path: 'src/a.ts' });
    expect(JSON.parse(out.content[0].text).found).toBe(false);
    const [sql] = (adapter.getAsync as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(sql).toContain('1=0');
  });

  it('normalises backslashes and a leading ./ in file_path', async () => {
    const { handler, adapter } = register();
    (adapter.getAsync as ReturnType<typeof vi.fn>).mockResolvedValue({ content_hash: 'h', line_count: 1 });
    await handler({ file_path: '.\\src\\a.ts', __projectId: 'p1' });
    const [, params] = (adapter.getAsync as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(params).toContain('src/a.ts');
  });

  it('handleCodeFileMeta stays a pure string function (dispatch path)', async () => {
    const adapter = { getAsync: vi.fn(async () => ({ content_hash: 'zzz', line_count: 7 })) };
    const text = await handleCodeFileMeta({ file_path: 'x.ts' }, adapter as never, 'tenant');
    expect(JSON.parse(text)).toMatchObject({ found: true, content_hash: 'zzz', line_count: 7 });
  });

  it('never binds an empty project id (the scope short-circuits instead)', async () => {
    const { handler, adapter } = register();
    await handler({ file_path: 'src/a.ts' });
    const [sql, params] = (adapter.getAsync as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(sql).toContain('1=0');
    expect(params).not.toContain('');
    expect(params).toEqual(['src/a.ts']);
  });
});

/** SA4E-445 NEW-15: the fail-closed scope against a REAL index (no mocks). */
describe('code_file_meta fail-closed tenant scope (real SQLite)', () => {
  async function seededAdapter(): Promise<SqliteAdapter> {
    const adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await adapter.exec(SCHEMA_V1);
    await adapter.run(
      `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes, line_count)
       VALUES ('p1', 'src/a.ts', 'src/a.ts', 'ts', 'hash-p1', 10, 3)`,
    );
    return adapter;
  }

  it('returns no rows when no project id is supplied (1=0)', async () => {
    const adapter = await seededAdapter();
    try {
      const out = await handleCodeFileMeta({ file_path: 'src/a.ts' }, adapter as never, undefined);
      expect(JSON.parse(out)).toEqual({ found: false, content_hash: null, line_count: null });
    } finally {
      await adapter.disconnect();
    }
  });

  it('returns the row of the matching project', async () => {
    const adapter = await seededAdapter();
    try {
      const out = await handleCodeFileMeta({ file_path: 'src/a.ts' }, adapter as never, 'p1');
      expect(JSON.parse(out)).toEqual({ found: true, content_hash: 'hash-p1', line_count: 3 });
    } finally {
      await adapter.disconnect();
    }
  });
});