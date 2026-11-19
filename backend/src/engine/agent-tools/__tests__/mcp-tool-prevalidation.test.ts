/**
 * SA4E-411 (DEFECT-01b) — Validate tool args BEFORE resolvePin() hits DB.
 *
 * Proves that path traversal (`../../../etc/passwd`), inverted line ranges,
 * `read_code_block` exceeding MAX_READ_LINES (120), and missing pin fields are
 * rejected synchronously WITHOUT issuing any DB query (`db.getAsync` = 0 calls).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryDatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools, MAX_READ_LINES } from '../core-tools.js';
import { createCoreAgentToolHandlers } from '../mcp-tool-handlers.js';

function makeSpyDeps() {
  const db = {
    getAsync: vi.fn().mockRejectedValue(new Error('DB_MUST_NOT_BE_CALLED')),
    allAsync: vi.fn().mockRejectedValue(new Error('DB_MUST_NOT_BE_CALLED')),
    runAsync: vi.fn().mockRejectedValue(new Error('DB_MUST_NOT_BE_CALLED')),
    execAsync: vi.fn().mockRejectedValue(new Error('DB_MUST_NOT_BE_CALLED')),
  } as unknown as QueryDatabaseAdapter;
  const retrieval = {
    pinOrThrow: vi.fn().mockRejectedValue(new Error('RETRIEVAL_MUST_NOT_BE_CALLED')),
  } as unknown as SnapshotRetrievalService;
  const tools = new CoreAgentTools(db, retrieval, () => Buffer.alloc(16), async () => '');
  return { db, retrieval, handlers: createCoreAgentToolHandlers(db, retrieval, tools) };
}

describe('DEFECT-01b: MCP core tool handlers validate args BEFORE DB pin lookup', () => {
  let db: QueryDatabaseAdapter;
  let handlers: ReturnType<typeof createCoreAgentToolHandlers>;

  beforeEach(() => {
    const deps = makeSpyDeps();
    db = deps.db;
    handlers = deps.handlers;
  });

  it('rejects path traversal on read_code_block without querying DB', async () => {
    const handler = handlers.get('read_code_block')!;
    await expect(
      handler({
        session_id: 'cs1',
        index_snapshot_id: 'S1',
        file_path: '../../../etc/passwd',
        start_line: 1,
        end_line: 10,
      }),
    ).rejects.toThrow(/INVALID_ARGS/);
    expect(db.getAsync).not.toHaveBeenCalled();
    expect(db.allAsync).not.toHaveBeenCalled();
  });

  it('rejects path traversal on get_file_skeleton without querying DB', async () => {
    const handler = handlers.get('get_file_skeleton')!;
    await expect(
      handler({
        session_id: 'cs1',
        index_snapshot_id: 'S1',
        file_path: '../../../etc/passwd',
      }),
    ).rejects.toThrow(/INVALID_ARGS/);
    expect(db.getAsync).not.toHaveBeenCalled();
  });

  it('rejects read_code_block exceeding MAX_READ_LINES (120) without querying DB', async () => {
    const handler = handlers.get('read_code_block')!;
    await expect(
      handler({
        session_id: 'cs1',
        index_snapshot_id: 'S1',
        file_path: 'src/auth.ts',
        start_line: 1,
        end_line: MAX_READ_LINES + 1,
      }),
    ).rejects.toThrow(/LINE_RANGE_EXCEEDED/);
    expect(db.getAsync).not.toHaveBeenCalled();
  });

  it('rejects inverted line range (start_line > end_line) without querying DB', async () => {
    const handler = handlers.get('read_code_block')!;
    await expect(
      handler({
        session_id: 'cs1',
        index_snapshot_id: 'S1',
        file_path: 'src/auth.ts',
        start_line: 50,
        end_line: 10,
      }),
    ).rejects.toThrow(/INVALID_ARGS/);
    expect(db.getAsync).not.toHaveBeenCalled();
  });

  it('still enforces SESSION_ID_REQUIRED and SNAPSHOT_ID_REQUIRED before DB', async () => {
    const handler = handlers.get('search_symbols')!;
    await expect(
      handler({ index_snapshot_id: 'S1', query: 'AuthService' }),
    ).rejects.toThrow(/SESSION_ID_REQUIRED/);
    await expect(
      handler({ session_id: 'cs1', query: 'AuthService' }),
    ).rejects.toThrow(/SNAPSHOT_ID_REQUIRED/);
    expect(db.getAsync).not.toHaveBeenCalled();
  });

  it('rejects invalid query_call_graph direction before querying DB', async () => {
    const handler = handlers.get('query_call_graph')!;
    await expect(
      handler({ session_id: 'cs1', index_snapshot_id: 'S1', symbol_id: 'sym1', direction: 'INVALID' }),
    ).rejects.toThrow();
    expect(db.getAsync).not.toHaveBeenCalled();
  });
});
