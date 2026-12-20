/**
 * SA4E-461 Wave 2 — shared fixtures of the hybrid test suites.
 *
 * Builds the FULL schema chain the hybrid legs read: MEMORY_SCHEMA +
 * controlled 010 (chunk tables) + controlled 020 (project_id predicate
 * column) on an in-memory SQLite, then seeds two projects with entries +
 * chunks + deterministic chunk vectors.
 */
import { SqliteAdapter } from '../../../../../database/adapters/SqliteAdapter.js';
import { MEMORY_SCHEMA } from '../../../schema/index.js';
import { applyChunkMigration } from '../../../migrations/010-add-knowledge-chunk.js';
import { applyChunkMigration020 } from '../../../migrations/020-add-knowledge-chunk-project-id.js';
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../vector/provenance.js';
import { GRAPH_SCHEMA } from '../../../../kb-graph/__tests__/KBGraphModule.fixtures.js';

/** The fixture options of the controlled migrations. */
export const MIGRATION_OPTS = { appliedBy: 'hybrid-test', backupRef: 'hybrid-test-backup' };

/** One seeded entry of a project. */
export interface SeedEntry {
  readonly content: string;
  readonly summary: string;
  readonly type?: string;
  readonly scope?: 'USER' | 'WORKSPACE' | 'PROJECT' | 'SHARED';
}

/** A seeded corpus: entry ids + the chunk ids owning their vectors. */
export interface SeededProject {
  readonly projectId: string;
  readonly entryIds: readonly number[];
  readonly chunkIds: readonly number[];
}

/** Build the full schema chain (MEMORY_SCHEMA + graph + 010 + 020) in memory. */
export async function makeHybridDb(): Promise<SqliteAdapter> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await db.exec(MEMORY_SCHEMA);
  // The graph leg reads graph_nodes/graph_edges — the Lot 1.5 fixture schema
  // (CREATE IF NOT EXISTS throughout; memory_audit is already in MEMORY_SCHEMA).
  await db.exec(GRAPH_SCHEMA);
  await applyChunkMigration(db, MIGRATION_OPTS);
  await applyChunkMigration020(db, MIGRATION_OPTS);
  return db;
}

/**
 * Seed one project: N entries, one chunk each, one ONNX-space vector each.
 * The vectors are deterministic: a base direction per project + a per-entry
 * offset — the cosine order is reproducible across runs.
 */
export async function seedProject(
  db: SqliteAdapter, projectId: string, entries: readonly SeedEntry[],
): Promise<SeededProject> {
  const entryIds: number[] = [];
  const chunkIds: number[] = [];
  let entryId = await nextId(db, 'knowledge_entries');
  let chunkId = await nextId(db, 'knowledge_chunk');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id, tags)
       VALUES (?, ?, ?, ?, 'WORKING', ?, ?, 'tester', '')`,
      [entryId, entry.content, entry.summary, entry.type ?? 'CONTEXT', entry.scope ?? 'PROJECT', projectId],
    );
    await db.runAsync(
      `INSERT INTO knowledge_chunk
         (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
          content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       VALUES (?, ?, ?, ?, ?, 0, 10, ?, ?, 'WORKING', ?, ?, 'tester', 'explicit', 'trusted', ?)`,
      [chunkId, entryId, `seed/${projectId}/doc-${i}.md`, i + 1, `Heading ${i}`,
        hashOf(`${projectId}:${i}`), entry.type ?? 'CONTEXT', entry.scope ?? 'PROJECT',
        projectId, entry.content],
    );
    await insertVector(db, chunkId, projectId, i);
    entryIds.push(entryId);
    chunkIds.push(chunkId);
    entryId++;
    chunkId++;
  }
  return { projectId, entryIds, chunkIds };
}

/** Insert one 384-dim ONNX vector for a chunk (deterministic direction). */
async function insertVector(
  db: SqliteAdapter, chunkId: number, projectId: string, index: number,
): Promise<void> {
  const vector = deterministicVector(projectId, index);
  const buffer = Buffer.from(new Float32Array(vector).buffer);
  // project_id rides the 020 column — the write-path stamp mirrors production
  // (the chunk writer always stamps the owning chunk's project).
  await db.runAsync(
    `INSERT INTO knowledge_chunk_vector
       (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
        needs_reindex, provenance_source, provenance_confidence, actor, actor_source, project_id)
     VALUES (?, ?, ?, ?, ?, 'onnx', 0, 'chunk_ingest', 'verified_recompute', 'tester', 'explicit', ?)`,
    [chunkId, buffer, DEFAULT_ACTIVE_MODEL, EMBEDDING_DIMENSIONS, hashOf(`vec:${chunkId}`), projectId],
  );
}

/**
 * A deterministic 384-dim vector: the project base direction + an entry
 * offset. Similarity between two entries of the SAME project is dominated
 * by the shared base; a different project points elsewhere.
 */
export function deterministicVector(projectId: string, index: number): number[] {
  const base = seedOf(projectId);
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (let d = 0; d < EMBEDDING_DIMENSIONS; d++) {
    vector[d] = base[d] + 0.01 * ((d + index) % 7);
  }
  return vector;
}

/** A float32 Buffer for a query vector (test convenience). */
export function queryBuffer(vector: readonly number[]): Buffer {
  return Buffer.from(new Float32Array(vector).buffer);
}

/** A stable pseudo-random base direction from a string seed. */
function seedOf(seed: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  let state = hashInt(seed);
  for (let d = 0; d < EMBEDDING_DIMENSIONS; d++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    vector[d] = (state % 1000) / 1000 - 0.5;
  }
  return vector;
}

/** Hash a string to a 64-char hex (the content_hash shape). */
function hashOf(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0').repeat(4).concat((h2 >>> 0).toString(16).padStart(8, '0').repeat(4)).slice(0, 64);
}

/** Hash a string to a positive integer (the RNG seed). */
function hashInt(text: string): number {
  let h = 0xdeadbeef;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 2654435761);
  return Math.abs(h) || 1;
}

/** The next free autoincrement-style id of a table. */
async function nextId(db: SqliteAdapter, table: string): Promise<number> {
  const row = await db.getAsync<{ max: number | null }>(`SELECT MAX(id) AS max FROM ${table}`);
  return (row?.max ?? 0) + 1;
}
