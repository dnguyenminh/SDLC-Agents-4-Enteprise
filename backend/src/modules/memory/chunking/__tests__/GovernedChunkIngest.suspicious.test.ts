/**
 * SA4E-463 §4.2 — suspicious content of an untrusted source is BLOCKED and
 * AUDITED by the governed chunk ingest (real SQLite, real chunk schema):
 * NO chunk row, NO vector, ONE `knowledge_quarantine` row (state blocked)
 * and ONE QUARANTINE audit row whose detail names the signal, not the content.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { SQLITE_CHUNK_SCHEMA_STATEMENTS } from '../../migrations/010-add-knowledge-chunk-ddl.js';
import { applyChunkMigration020 } from '../../migrations/020-add-knowledge-chunk-project-id.js';
import { GovernedChunkIngest } from '../GovernedChunkIngest.js';
import { AstBodyChunkSource, NoTreeProvider } from '../AstBodyChunkSource.js';
import { ActorResolver } from '../../security/ActorResolver.js';

const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];
const embedder = {
  backendKind: () => 'onnx',
  embed: async (texts: string[]) => texts.map(() => ({ vector: new Array(384).fill(0.1), modelId: 'model-a' })),
};
const actor = new ActorResolver().resolve('mallory');

/** An ingest input from an upload or a project file. */
function input(text: string, sourceKind: 'upload' | 'project_file') {
  return {
    entryId: 1, text, sourceFilePath: 'upload/x.html', sourceKind,
    insideAllowedRoot: sourceKind === 'project_file', projectId: 'p1', scope: 'PROJECT',
    type: 'DOCUMENT', tier: 'T1', actor,
  };
}

describe('SA4E-463 §4.2 — suspicious content is blocked + audited', () => {
  let db: SqliteAdapter;
  let adapter: DatabaseAdapter;
  let ingest: GovernedChunkIngest;
  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
    for (const statement of SQLITE_CHUNK_SCHEMA_STATEMENTS) await db.exec(statement);
    await applyChunkMigration020(db, { appliedBy: 'test', backupRef: 'test-backup' });
    await db.runAsync(`INSERT INTO knowledge_entries (id, content, summary, type) VALUES (1, 'b', 's', 'DOCUMENT')`);
    adapter = new SqliteDbAdapter(db as never) as unknown as DatabaseAdapter;
    ingest = new GovernedChunkIngest(adapter, { embedder, source: new AstBodyChunkSource(new NoTreeProvider()) });
  });

  it('an uploaded page with a script is blocked: 0 chunks, 1 blocked hold, 1 audit row', async () => {
    const result = await ingest.ingest(input('<h1>Promo</h1><script>steal()</script>', 'upload'));
    expect(result).toMatchObject({ held: true, chunksCreated: 0, vectorsWritten: 0 });
    expect(await db.allAsync('SELECT id FROM knowledge_chunk')).toHaveLength(0);
    const holds = await db.allAsync<{ state: string; reason_code: string; reason_detail: string; trust_tier: string }>(
      'SELECT state, reason_code, reason_detail, trust_tier FROM knowledge_quarantine');
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ state: 'blocked', reason_code: 'KB_TRUST_SUSPICIOUS', trust_tier: 'suspicious' });
    expect(holds[0].reason_detail).toContain('script-embedded');
    expect(holds[0].reason_detail).not.toContain('steal()');
    const audit = await db.allAsync<{ details: string; actor: string }>(
      "SELECT details, actor FROM memory_audit WHERE operation = 'QUARANTINE'");
    expect(audit).toHaveLength(1);
    expect(audit[0].actor).toBe('mallory');
  });

  it('an upload with an embedded API key is blocked and the key is never stored', async () => {
    const key = 'AKIAABCDEFGHIJKLMNOP';
    await ingest.ingest(input(`creds ${key}`, 'upload'));
    const [hold] = await db.allAsync<{ state: string; reason_detail: string }>(
      'SELECT state, reason_detail FROM knowledge_quarantine');
    expect(hold.state).toBe('blocked');
    expect(hold.reason_detail).toContain('credential-embedded:api_key');
    const stored = JSON.stringify(await db.allAsync('SELECT * FROM knowledge_quarantine'))
      + JSON.stringify(await db.allAsync('SELECT * FROM memory_audit'));
    expect(stored).not.toContain(key);
  });

  it('a clean upload is still only HELD (unverified), not blocked', async () => {
    await ingest.ingest(input('A plain uploaded note about the roadmap.', 'upload'));
    const [hold] = await db.allAsync<{ state: string }>('SELECT state FROM knowledge_quarantine');
    expect(hold.state).toBe('quarantined');
  });

  it('a trusted project file with an HTML example is published (not scanned)', async () => {
    const result = await ingest.ingest(input('Example: <script>init()</script>', 'project_file'));
    expect(result.held).toBe(false);
    expect(result.chunksCreated).toBe(1);
    expect(await db.allAsync('SELECT id FROM knowledge_quarantine')).toHaveLength(0);
  });
});
