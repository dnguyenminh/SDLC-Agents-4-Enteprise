/**
 * SA4E-460 — `GovernedChunkIngest` (the real DB, the real chunk schema).
 *
 * The two mandated branches (the SM clarification):
 *   - a CHUNK hold (the model space does not match) ⇒ the chunk row EXISTS
 *     (`quarantine_state = 'quarantined'`, the masked body), ZERO
 *     `knowledge_chunk_vector` rows, ONE `knowledge_quarantine` row (chunk_id)
 *     and the audit — the chunk row is NEVER deleted;
 *   - an ENTRY hold (the trust tier is not `trusted`) ⇒ NO chunk row, ONE
 *     `knowledge_quarantine` row (entry_id) and the audit.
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

const resolver = new ActorResolver();

/** The B-22 attribution columns of migration 010. */
const ATTRIBUTION_DDL = [
  `ALTER TABLE memory_audit ADD COLUMN project_id TEXT NOT NULL DEFAULT 'legacy'`,
  `ALTER TABLE memory_audit ADD COLUMN actor TEXT NOT NULL DEFAULT 'system'`,
  `ALTER TABLE memory_audit ADD COLUMN actor_source TEXT NOT NULL DEFAULT 'sentinel'`,
];

/** The embedder of the tests — the ONNX runtime is not available in a unit test. */
function fakeEmbedder(modelId = 'model-a', dimensions = 384) {
  return {
    backendKind: () => 'onnx',
    embed: async (texts: string[]) => texts.map(() => ({
      vector: new Array(dimensions).fill(0.1), modelId,
    })),
  };
}

/** The ingest input of a trusted project file. */
function trustedInput(entryId: number, text: string) {
  return {
    entryId, text, sourceFilePath: 'src/a.ts', sourceKind: 'project_file' as const,
    insideAllowedRoot: true, projectId: 'p1', scope: 'PROJECT', type: 'DOCUMENT',
    tier: 'T1', actor: resolver.resolve('alice'),
  };
}

describe('SA4E-460 — GovernedChunkIngest', () => {
  let db: SqliteAdapter;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    for (const ddl of ATTRIBUTION_DDL) await db.exec(ddl);
    for (const statement of SQLITE_CHUNK_SCHEMA_STATEMENTS) await db.exec(statement);
    // SA4E-461 BR-W2-16: the write-path stamp requires the 020 column — the
    // fixture carries the CURRENT schema contract (010 + 020), like production.
    await applyChunkMigration020(db, { appliedBy: 'test', backupRef: 'test-backup' });
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type) VALUES (?, ?, ?, ?)`,
      [1, 'a body', 'a summary', 'DOCUMENT'],
    );
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type) VALUES (?, ?, ?, ?)`,
      [2, 'another body', 'another summary', 'DOCUMENT'],
    );
    adapter = new SqliteDbAdapter(db as never) as unknown as DatabaseAdapter;
  });

  it('UT-GCI-01: the happy path writes the chunk row + its vector', async () => {
    const ingest = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder(),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    const result = await ingest.ingest(trustedInput(1, 'a body'));
    expect(result.chunksCreated).toBe(1);
    expect(result.vectorsWritten).toBe(1);
    expect(result.chunksQuarantined).toBe(0);
    const chunks = await db.allAsync<Record<string, unknown>>('SELECT * FROM knowledge_chunk');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].quarantine_state).toBe('none');
    expect(chunks[0].masked).toBe(1);
    const vectors = await db.allAsync<Record<string, unknown>>('SELECT * FROM knowledge_chunk_vector');
    expect(vectors).toHaveLength(1);
    expect(vectors[0].model).toBe('model-a');
    expect(vectors[0].backend_kind).toBe('onnx');
  });

  it('UT-GCI-02: a MODEL MISMATCH ⇒ 0 vectors + the chunk row is held (never deleted)', async () => {
    const first = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder('model-a'),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await first.ingest(trustedInput(1, 'the first body'));

    const second = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder('model-b'),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    const result = await second.ingest(trustedInput(2, 'the second body'));
    expect(result.vectorsWritten).toBe(0);
    expect(result.chunksQuarantined).toBeGreaterThanOrEqual(1);
    expect(result.chunksCreated).toBe(result.chunksQuarantined);

    const chunks = await db.allAsync<Record<string, unknown>>('SELECT * FROM knowledge_chunk');
    const held = chunks.find((chunk) => chunk.quarantine_state === 'quarantined');
    expect(held).toBeDefined();
    const vectors = await db.allAsync<Record<string, unknown>>(
      'SELECT * FROM knowledge_chunk_vector WHERE chunk_id = ?', [held!.id],
    );
    expect(vectors).toHaveLength(0);
  });

  it('UT-GCI-03: the model mismatch writes ONE quarantine row (chunk_id) + the audit', async () => {
    const ingest = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder('model-a'),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await ingest.ingest(trustedInput(1, 'the first body'));
    const mismatched = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder('model-b'),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await mismatched.ingest(trustedInput(2, 'the second body'));

    const holds = await db.allAsync<Record<string, unknown>>(
      'SELECT * FROM knowledge_quarantine WHERE chunk_id IS NOT NULL',
    );
    expect(holds).toHaveLength(1);
    expect(holds[0].reason_code).toBe('KB_CHUNK_MODEL_MISMATCH');
    expect(holds[0].state).toBe('quarantined');
    const audits = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'QUARANTINE'`,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0].actor).toBe('alice');
    expect(audits[0].actor_source).toBe('explicit');
  });

  it('UT-GCI-04: an ENTRY hold ⇒ 0 chunk rows + ONE quarantine row (entry_id)', async () => {
    const ingest = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder(),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    const result = await ingest.ingest({
      ...trustedInput(1, 'an inline body'), sourceKind: 'inline', insideAllowedRoot: undefined,
    });
    expect(result.held).toBe(true);
    expect(result.chunksCreated).toBe(0);
    expect(result.vectorsWritten).toBe(0);
    const chunks = await db.allAsync<Record<string, unknown>>('SELECT * FROM knowledge_chunk');
    expect(chunks).toHaveLength(0);
    const holds = await db.allAsync<Record<string, unknown>>(
      'SELECT * FROM knowledge_quarantine WHERE entry_id = ? AND chunk_id IS NULL', [1],
    );
    expect(holds).toHaveLength(1);
    expect(holds[0].reason_code).toBe('KB_TRUST_UNVERIFIED');
    const audits = await db.allAsync<Record<string, unknown>>(
      `SELECT * FROM memory_audit WHERE operation = 'QUARANTINE'`,
    );
    expect(audits).toHaveLength(1);
  });

  it('UT-GCI-05: the chunk body is MASKED (the raw secret never reaches the DB)', async () => {
    const ingest = new GovernedChunkIngest(adapter, {
      embedder: fakeEmbedder(),
      source: new AstBodyChunkSource(new NoTreeProvider()),
    });
    await ingest.ingest(trustedInput(1, 'the api_key=sk-abcdefghijklmnopqrstuvwxyz012345 body'));
    const chunks = await db.allAsync<Record<string, unknown>>('SELECT body FROM knowledge_chunk');
    expect(chunks[0].body).not.toContain('sk-abcdefghijklmnopqrstuvwxyz012345');
    expect(chunks[0].body).toContain('[REDACTED]');
  });
});
