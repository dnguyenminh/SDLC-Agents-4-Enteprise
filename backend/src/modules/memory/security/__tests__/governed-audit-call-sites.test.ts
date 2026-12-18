/**
 * SA4E-460 B-22 — the attributed audit at the REAL call sites (TDD §7.3).
 *
 * INGEST / INGEST_FILE / SEARCH write EXACTLY ONE `memory_audit` row that
 * carries the actor, the actor source, the project and the scope — for a real
 * principal AND for the sentinel branch.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';
import { MemoryEngine } from '../../engine/index.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { handleIngest } from '../../dispatchers/crud-ingest.js';
import { handleSearch } from '../../dispatchers/search.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';

const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];

const PENDING_TASKS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pending_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_type TEXT NOT NULL,
    entry_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    payload TEXT NOT NULL,
    error TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 3,
    project_id TEXT DEFAULT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT,
    FOREIGN KEY (entry_id) REFERENCES knowledge_entries(id)
  );
`;

describe('SA4E-460 B-22 — the attributed audit at the real call sites', () => {
  let db: SqliteAdapter;
  let adapter: SqliteDbAdapter;
  let engine: MemoryEngine;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    await db.exec(PENDING_TASKS_SCHEMA);
    for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
    adapter = new SqliteDbAdapter(db as never);
    engine = new MemoryEngine(adapter);
  });

  it('UT-AUDIT-01: the INGEST row carries the explicit actor and the project', async () => {
    const scopeCtx = { projectId: 'p1', userId: 'bob', scope: 'PROJECT' } as never;
    await handleIngest(
      engine, scopeCtx, undefined,
      { content: 'a body', summary: 'a summary', type: 'DOCUMENT', actor: 'alice' },
      adapter as unknown as DatabaseAdapter, false,
    );
    const rows = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'INGEST'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('alice');
    expect(rows[0].actor_source).toBe('explicit');
    expect(rows[0].project_id).toBe('p1');
    expect(rows[0].entry_id).not.toBeNull();
  });

  it('UT-AUDIT-02: without an explicit actor the session branch is used', async () => {
    const scopeCtx = { projectId: 'p1', userId: 'bob', scope: 'PROJECT' } as never;
    await handleIngest(
      engine, scopeCtx, undefined,
      { content: 'a body', summary: 'a summary', type: 'DOCUMENT' },
      adapter as unknown as DatabaseAdapter, false,
    );
    const rows = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'INGEST'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('bob');
    expect(rows[0].actor_source).toBe('session');
  });

  it('UT-AUDIT-03: the sentinel branch STILL writes its row', async () => {
    await handleIngest(
      engine, undefined, undefined,
      { content: 'a body', summary: 'a summary', type: 'DOCUMENT' },
      adapter as unknown as DatabaseAdapter, false,
    );
    const rows = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'INGEST'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('system');
    expect(rows[0].actor_source).toBe('sentinel');
  });

  it('UT-AUDIT-04: the SEARCH row carries the actor and the project', async () => {
    const scopeCtx = { projectId: 'p1', userId: 'bob', scope: 'PROJECT' } as never;
    await handleSearch(engine, scopeCtx, { query: 'a query', actor: 'alice' });
    const rows = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'SEARCH'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe('alice');
    expect(rows[0].actor_source).toBe('explicit');
    expect(rows[0].project_id).toBe('p1');
  });
});
