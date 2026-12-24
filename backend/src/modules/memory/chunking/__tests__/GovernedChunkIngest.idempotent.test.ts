/**
 * SA4E-460 — idempotent re-ingest, heading paths, degraded status and the
 * fail-closed model-space guard (the real SQLite chunk schema).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { SQLITE_CHUNK_SCHEMA_STATEMENTS } from '../../migrations/010-add-knowledge-chunk-ddl.js';
import { applyChunkMigration020 } from '../../migrations/020-add-knowledge-chunk-project-id.js';
import { GovernedChunkIngest, ingestChunksIfAvailable } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { ChunkModelSpaceGuard } from '../../vector/chunk/ChunkModelSpaceGuard.js';
import { headingPathAt } from '../heading-path.js';
import { fakeEmbedder, inputFor } from './br16-stamp-fixtures.js';

const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];

describe('SA4E-460 — idempotent re-ingest + degraded status', () => {
  let db: SqliteAdapter;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
    for (const statement of SQLITE_CHUNK_SCHEMA_STATEMENTS) await db.exec(statement);
    await applyChunkMigration020(db, { appliedBy: 'test', backupRef: 'test-backup' });
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type) VALUES (1, 'a body', 's', 'DOCUMENT')`);
    adapter = new SqliteDbAdapter(db as never) as unknown as DatabaseAdapter;
  });

  const ingestOver = (a: DatabaseAdapter) => new GovernedChunkIngest(a, {
    embedder: fakeEmbedder(), source: new AstBodyChunkSource(new NoTreeProvider()),
  });
  const count = async (table: string) =>
    Number((await adapter.getAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n ?? 0);

  it('UT-IDEMP-01: ingesting the same entry twice keeps the chunk + vector counts', async () => {
    const first = await ingestOver(adapter).ingest(inputFor(1, 'p1'));
    const chunks = await count('knowledge_chunk');
    const vectors = await count('knowledge_chunk_vector');
    const second = await ingestOver(adapter).ingest(inputFor(1, 'p1'));
    expect(first.chunksCreated).toBe(2);
    expect(second.chunksCreated).toBe(2);
    expect(await count('knowledge_chunk')).toBe(chunks);
    expect(await count('knowledge_chunk_vector')).toBe(vectors);
    expect(await count('knowledge_chunk_vector')).toBe(2);
  });

  it('UT-IDEMP-02: a re-ingest with a smaller text drops the stale chunks', async () => {
    await ingestOver(adapter).ingest(inputFor(1, 'p1'));
    await ingestOver(adapter).ingest({ ...inputFor(1, 'p1'), text: 'short text' });
    expect(await count('knowledge_chunk')).toBe(1);
    expect(await count('knowledge_chunk_vector')).toBe(1);
  });

  it('UT-HEAD-01: chunks carry the real markdown heading path; page stays null', async () => {
    const text = '# Guide\n\n## Setup\n\n' + 'install the tool carefully. '.repeat(10);
    await ingestOver(adapter).ingest({ ...inputFor(1, 'p1'), text });
    const row = await adapter.getAsync<{ heading_path: string; page: number | null }>(
      'SELECT heading_path, page FROM knowledge_chunk WHERE entry_id = 1');
    expect(row?.page).toBeNull();
    expect(row?.heading_path).toBe('Guide > Setup');
  });

  it('UT-HEAD-02: headingPathAt ignores headings inside code fences and closes deeper levels', () => {
    const text = '# A\n## B\n```\n# not a heading\n```\n# C\ntext';
    expect(headingPathAt(text, text.length)).toBe('C');
    expect(headingPathAt(text, text.indexOf('# not'))).toBe('A > B');
    expect(headingPathAt('no headings here', 10)).toBe('');
  });

  it('UT-DEGRADED-01: a failing ingest returns a typed failed result, not null', async () => {
    // The schema probe itself fails (lost connection): the caller must see a degraded result.
    const broken = new Proxy(adapter, {
      get(target, prop, receiver) {
        if (prop === 'allAsync' || prop === 'getAsync') {
          return async () => { throw new Error('connection lost'); };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const result = await ingestChunksIfAvailable(broken, inputFor(1, 'p1'));
    expect(result).not.toBeNull();
    expect(result?.failed).toBe(true);
    expect(result?.skipped).toBe('KB_CHUNK_INGEST_FAILED');
    expect(result?.error).toContain('connection lost');
  });
  it('UT-GUARD-01: the guard fails closed when the corpus cannot be read', async () => {
    await db.exec('DROP TABLE knowledge_chunk_vector');
    const guard = new ChunkModelSpaceGuard(adapter);
    await expect(guard.check({ backendKind: 'onnx', model: 'm', dimensions: 384 })).rejects.toThrow();
  });
});
