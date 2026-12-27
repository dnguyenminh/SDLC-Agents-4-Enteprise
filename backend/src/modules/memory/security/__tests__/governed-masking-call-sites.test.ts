/**
 * SA4E-460 B-19 — the four REAL call sites of the masking gate (TDD §7.2).
 *
 * The invariant: `detect → mask → embed → persist` — a raw secret never
 * reaches an embedding payload, a `knowledge_vectors` provenance hash or the
 * pending vector task of an ingest.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, rmSync, writeFileSync } from 'fs';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import pino from 'pino';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { SqliteDbAdapter } from '../../task-queue/SqliteDbAdapter.js';
import { MemoryEngine } from '../../engine/index.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { handleIngest } from '../../dispatchers/crud-ingest.js';
import { handleIngestFile } from '../../dispatchers/crud-ingest-file.js';
import { processVectorEmbeddingTask } from '../../task-queue/code-summary.js';
import { persistLiveEmbedding } from '../../vector/vector-writer.js';
import { contentHash } from '../../vector/provenance.js';
import { createGovernedMasker } from '../GovernedMasker.js';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';

const logger = pino({ level: 'silent' });
const API_KEY = 'sk-abcdefghijklmnopqrstuvwxyz012345';
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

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

/** A 384-dim vector. */
function onnxVector(): number[] {
  return new Array(384).fill(0.1);
}

/** A temp markdown file that carries a raw secret. */
function secretFile(): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-460-mask-'));
  const file = path.join(dir, 'secret.md');
  fs.writeFileSync(file, `# The key\n\nthe key is ${API_KEY}\n`);
  return { dir, file };
}

/** The source of a dispatcher module (the static wiring proof). */
function readDispatcherSource(file: string): string {
  return readFileSync(new URL(`../../dispatchers/${file}`, import.meta.url), 'utf-8');
}

describe('SA4E-460 B-19 — the masking gate at the real call sites', () => {
  let db: SqliteAdapter;
  let adapter: SqliteDbAdapter;
  let engine: MemoryEngine;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await db.exec(MEMORY_SCHEMA);
    await db.exec(PENDING_TASKS_SCHEMA);
    adapter = new SqliteDbAdapter(db as never);
    engine = new MemoryEngine(adapter);
  });

  it('UT-CALLSITE-01: mem_ingest enqueues the MASKED text (crud-ingest.ts)', async () => {
    await handleIngest(
      engine, undefined, undefined,
      { content: `the key is ${API_KEY}`, summary: 'a summary', type: 'DOCUMENT' },
      adapter as unknown as DatabaseAdapter, true,
    );
    const row = await db.getAsync<{ payload: string }>(
      `SELECT payload FROM pending_tasks WHERE task_type = 'VECTOR_EMBEDDING'`,
    );
    expect(row).toBeDefined();
    const payload = JSON.parse(row!.payload);
    expect(String(payload.text)).not.toContain(API_KEY);
    expect(String(payload.text)).toContain('[REDACTED');
  });

  it('UT-CALLSITE-02: the embedding service NEVER receives the raw text (code-summary.ts)', async () => {
    const result = await db.runAsync(
      `INSERT INTO knowledge_entries (content, summary, type) VALUES (?, ?, ?)`,
      ['entry body', 'entry summary', 'document'],
    );
    const entryId = Number(result.lastInsertRowid);
    const captured: string[] = [];
    const embeddingService = {
      generateEmbeddingDetailed: vi.fn(async (text: string) => {
        captured.push(text);
        return { vector: onnxVector(), modelId: MODEL };
      }),
    };
    const deps = {
      repo: { markCompleted: vi.fn(), resetForRetry: vi.fn() },
      engine, config: {} as never, logger, embeddingService,
    } as never;
    await processVectorEmbeddingTask(
      deps,
      { id: 1, task_type: 'VECTOR_EMBEDDING', entry_id: entryId, payload: JSON.stringify({ text: `token=${API_KEY}` }) } as never,
      { text: `token=${API_KEY}` },
    );
    expect(captured).toHaveLength(1);
    expect(captured[0]).not.toContain(API_KEY);
    expect(captured[0]).toContain('[REDACTED');
  });

  it('UT-CALLSITE-03: the stored provenance hash is the hash of the MASKED text (vector-writer.ts)', async () => {
    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const adapterFake = {
      getEngine: () => 'postgresql',
      runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
        executed.push({ sql, params });
        return { changes: 1, lastInsertRowid: 1 };
      }),
      getAsync: vi.fn(async () => undefined),
      allAsync: vi.fn(async (sql: string) => (
        sql.includes('information_schema.columns') ? [{ column_name: 'embedding' }] : []
      )),
    } as unknown as DatabaseAdapter;
    await persistLiveEmbedding(adapterFake, logger, {
      entryId: 5, vector: onnxVector(), modelId: MODEL, text: `token=${API_KEY}`,
    });
    const insert = executed.find((item) => item.sql.includes('INSERT INTO knowledge_vectors'));
    expect(insert).toBeDefined();
    const masked = await createGovernedMasker().maskForStorage(`token=${API_KEY}`);
    const hashes = insert!.params.filter((value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value));
    expect(hashes).toContain(contentHash(masked.maskedText));
    expect(hashes).not.toContain(contentHash(`token=${API_KEY}`));
  });

  it('UT-CALLSITE-04: the ingest-file path masks before the vector task (runtime proof)', async () => {
    const { dir, file } = secretFile();
    try {
      await handleIngestFile(engine, undefined, dir, { file_path: file }, undefined, adapter as unknown as DatabaseAdapter, true);
      const row = await db.getAsync<{ payload: string }>(
        `SELECT payload FROM pending_tasks WHERE task_type = 'VECTOR_EMBEDDING'`,
      );
      expect(row).toBeDefined();
      const payload = JSON.parse(row!.payload);
      expect(String(payload.text)).not.toContain(API_KEY);
      expect(String(payload.text)).toContain('[REDACTED');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('UT-CALLSITE-05: the masking call precedes the vector task in the real chain (static proof)', () => {
    const handler = readDispatcherSource('crud-ingest-file.ts');
    const pipeline = readDispatcherSource('ingest-file-pipeline.ts');
    const support = readDispatcherSource('ingest-entry-support.ts');
    expect(handler).toContain('runIngestFile');
    expect(pipeline).toContain('createMaskedVectorTask');
    expect(support.indexOf('safeMaskForEmbedding')).toBeLessThan(support.indexOf('TaskType.VECTOR_EMBEDDING'));
  });
});
