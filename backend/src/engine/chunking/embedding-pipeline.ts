/**
 * SA4E-419 — Embedding pipeline: V6 snapshot tables → zero-fat chunks →
 * embedding_set / code_embedding / FTS5 (§5 + §4).
 *
 * Separation of concerns (§10.4):
 *  - ensureSnapshotChunks(): chunking belongs to the PARSE — runs once per
 *    snapshot (stage H part 1); idempotent (skips when chunks already exist).
 *  - embedSnapshotChunks(): creates a NEW embedding_set + code_embedding rows
 *    referencing the EXISTING chunks — change model WITHOUT reparse. The
 *    embedding text is recovered from code_chunk_fts (stored at chunk time).
 *
 * Embedding content = [fp] + [sig] + [doc] + [deps.calls] — body NEVER embedded.
 * DEV-FIX-1: chunk rows and embedding rows are written in ONE transaction each, so
 * a crash never leaves a half-chunked snapshot or an orphan embedding_set.
 */

import { randomUUID } from 'node:crypto';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { chunkFile, estimateTokens, type ASTCodeChunk } from './ast-chunker.js';
import { loadChunkInputs } from './chunk-inputs.js';
import { withTransaction } from '../db/tx.js';

const logger = pino({ name: 'embedding-pipeline' });

export interface EmbedModelConfig {
  modelKey: string;
  modelVersion: string;
  dimensions: number;
  preprocessingVersion: string;
  tokenizerVersion: string;
  chunkerVersion: string;
}

export interface EmbedStats {
  snapshotId: string;
  embeddingSetId: string;
  /** chunks available for this snapshot (created now or previously). */
  chunksAvailable: number;
  /** true when chunking ran in this call (first embed for the snapshot). */
  chunkedNow: boolean;
  embeddedCount: number;
  embeddedTexts: string[];
  /** true when a complete embedding_set for the same model key already existed. */
  reused?: boolean;
}

type SourceLoader = (relativePath: string) => Promise<string>;

/** Stage H part 1 — chunk once per snapshot (idempotent, atomic). */
export async function ensureSnapshotChunks(
  db: QueryDatabaseAdapter,
  snapshotId: string,
  projectId: string,
  sourceLoader?: SourceLoader,
): Promise<boolean> {
  if (await hasChunks(db, snapshotId)) return false;
  const { symbolsByFile, external, depsBySymbolId } = await loadChunkInputs(db, snapshotId);
  if (symbolsByFile.size > 0 && !sourceLoader) {
    throw new Error('SOURCE_LOADER_REQUIRED: a sourceLoader is needed to read file bodies (empty bodies would be silent data loss)');
  }
  const chunks: ASTCodeChunk[] = [];
  for (const [filePath, symbols] of symbolsByFile) {
    const source = await sourceLoader!(filePath);
    chunks.push(...chunkFile({ filePath, source, symbols, depsBySymbolId }));
  }
  for (const ext of external) {
    chunks.push(...chunkFile({ filePath: '<external>', source: '', symbols: [{ ...ext, isExternal: true }], depsBySymbolId }));
  }
  return withTransaction(db, async () => {
    if (await hasChunks(db, snapshotId)) return false; // lost a race: someone else chunked
    await insertChunks(db, snapshotId, projectId, chunks);
    logger.info({ snapshotId, chunks: chunks.length }, '[embedding-pipeline] snapshot chunked');
    return true;
  });
}

async function hasChunks(db: QueryDatabaseAdapter, snapshotId: string): Promise<boolean> {
  const row = await db.getAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM code_chunk WHERE snapshot_id = ?`, [snapshotId]);
  return Number(row?.c ?? 0) > 0;
}

/** Insert chunk rows + FTS rows. Caller owns the transaction; errors propagate. */
async function insertChunks(db: QueryDatabaseAdapter, snapshotId: string, projectId: string, chunks: ASTCodeChunk[]): Promise<void> {
  const chunkIndexByFile = new Map<string, number>();
  for (const chunk of chunks) {
    const rowId = randomUUID();
    const nextIdx = chunkIndexByFile.get(chunk.fp) ?? 0;
    chunkIndexByFile.set(chunk.fp, nextIdx + 1);
    // Real size of THIS chunk: skeleton chunks have an empty body, body chunks an empty skeleton.
    const tokenCount = Math.max(chunk.tokens.skeleton_tokens, chunk.tokens.body_tokens, estimateTokens(chunk.sig));
    await db.runAsync(
      `INSERT INTO code_chunk (id, project_id, snapshot_id, symbol_id, sfr_id, chunk_index,
         start_line, end_line, content_ref, token_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [rowId, projectId, snapshotId, chunk.symbol_id, chunk.sfr_id, nextIdx,
       chunk.rng[0], chunk.rng[1], `ast:${chunk.id}`, tokenCount],
    );
    // FTS content = the embedding text ([fp]+[sig]+[doc]+[deps.calls], no body).
    // Delete-before-insert works safely on both SQLite FTS5 (no ON CONFLICT) and PostgreSQL.
    await db.runAsync(`DELETE FROM code_chunk_fts WHERE chunk_id = ?`, [rowId]);
    await db.runAsync(
      `INSERT INTO code_chunk_fts (chunk_id, content) VALUES (?, ?)`,
      [rowId, `${chunk.fp}\n${chunk.sig}\n${chunk.doc ?? ''}${chunk.deps.calls.length ? `\ncalls: ${chunk.deps.calls.join(', ')}` : ''}`],
    );
  }
}

/** Create a NEW embedding_set over the EXISTING chunks (§10.4 — no reparse). */
export async function embedSnapshotChunks(
  db: QueryDatabaseAdapter,
  snapshotId: string,
  projectId: string,
  model: EmbedModelConfig,
  embedFn: (text: string) => Buffer | Promise<Buffer>,
  sourceLoader?: SourceLoader,
): Promise<EmbedStats> {
  const chunkedNow = await ensureSnapshotChunks(db, snapshotId, projectId, sourceLoader);
  const rows = await db.allAsync<{ id: string; content: string }>(
    `SELECT c.id, f.content FROM code_chunk c
     JOIN code_chunk_fts f ON f.chunk_id = c.id
     WHERE c.snapshot_id = ? ORDER BY c.id`,
    [snapshotId],
  );
  const reused = await findCompleteSet(db, snapshotId, model, rows.length);
  if (reused) return stats(snapshotId, reused, rows, chunkedNow, true);

  // Embed (and validate) EVERYTHING before touching the DB: a model failure persists nothing.
  const vectors = await embedRows(rows, embedFn, model.dimensions);
  const setId = randomUUID();
  await withTransaction(db, async () => {
    await db.runAsync(
      `INSERT INTO embedding_set (id, project_id, code_index_snapshot_id, model_key, model_version,
         dimensions, preprocessing_version, tokenizer_version, chunker_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [setId, projectId, snapshotId, model.modelKey, model.modelVersion, model.dimensions,
       model.preprocessingVersion, model.tokenizerVersion, model.chunkerVersion],
    );
    for (let i = 0; i < rows.length; i++) {
      await db.runAsync(
        `INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES (?, ?, ?, ?)`,
        [projectId, setId, rows[i].id, vectors[i]],
      );
    }
  });
  logger.info({ snapshotId, embeddingSetId: setId, embedded: rows.length, chunkedNow }, '[embedding-pipeline] embedding set created');
  return stats(snapshotId, setId, rows, chunkedNow, false);
}

/** Embed all rows sequentially (CPU/ONNX-safe) and verify every vector length. */
async function embedRows(
  rows: ReadonlyArray<{ content: string }>,
  embedFn: (text: string) => Buffer | Promise<Buffer>,
  dimensions: number,
): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const r of rows) out.push(checkSize(await embedFn(r.content), dimensions));
  return out;
}

/** A vector must be exactly dimensions × 4 bytes (float32) — never truncated later. */
function checkSize(vector: Buffer, dimensions: number): Buffer {
  if (vector.byteLength !== dimensions * 4) {
    throw new Error(`EMBEDDING_DIMENSION_MISMATCH: embedder returned ${vector.byteLength} bytes, expected ${dimensions * 4}`);
  }
  return vector;
}

/** Existing set with the same UNIQUE key that already covers every chunk (atomic ⇒ always complete). */
async function findCompleteSet(db: QueryDatabaseAdapter, snapshotId: string, m: EmbedModelConfig, chunkCount: number): Promise<string | null> {
  const row = await db.getAsync<{ id: string; n: number }>(
    `SELECT es.id, (SELECT COUNT(*) FROM code_embedding e WHERE e.embedding_set_id = es.id) AS n
     FROM embedding_set es
     WHERE es.code_index_snapshot_id = ? AND es.model_key = ? AND es.model_version = ? AND es.preprocessing_version = ?`,
    [snapshotId, m.modelKey, m.modelVersion, m.preprocessingVersion],
  );
  return row && Number(row.n) === chunkCount ? row.id : null;
}

function stats(snapshotId: string, embeddingSetId: string, rows: Array<{ content: string }>, chunkedNow: boolean, reused: boolean): EmbedStats {
  return {
    snapshotId, embeddingSetId, chunkedNow, reused,
    chunksAvailable: rows.length,
    embeddedCount: rows.length,
    embeddedTexts: rows.map((r) => r.content),
  };
}
