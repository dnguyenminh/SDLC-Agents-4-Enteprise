/**
 * admin/db/kb-embeddings.ts — KB embedding data for visualization.
 * SA4E-50: Uses getDbAdapter() async methods for PostgreSQL/SQLite support.
 * Vector parsing (Float32Array) is engine-agnostic; runs on the returned blobs.
 */

import pino from 'pino';
import { getDbAdapter, getActiveEngine } from './core.js';
import type { DatabaseEngine } from '../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../database/dialect/DialectHelper.js';

const logger = pino({ name: 'kb-embeddings' });
/** Check if a table exists using cross-engine DialectHelper query. */
async function hasTable(tableName: string): Promise<boolean> {
  const adapter = getDbAdapter();
  const dialect = new DialectHelper(getActiveEngine() as DatabaseEngine);
  const row = await adapter.getAsync<Record<string, string>>(
    dialect.tableExistsQuery(tableName),
  );
  return !!row;
}

/** Deterministic hash-based 2D position from content string. */
function hashPosition(content: string): { x: number; y: number } {
  let h1 = 0, h2 = 0;
  for (let j = 0; j < content.length; j++) {
    h1 = (h1 * 31 + content.charCodeAt(j)) & 0x7fffffff;
    h2 = (h2 * 37 + content.charCodeAt(j)) & 0x7fffffff;
  }
  return { x: +((h1 % 1000) / 1000).toFixed(3), y: +((h2 % 1000) / 1000).toFixed(3) };
}

/** Parse a pgvector text literal (`[0.1,0.2,...]`) into a number array. */
function parsePgVectorLiteral(value: string): number[] {
  const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((part) => Number(part.trim())).filter((n) => Number.isFinite(n));
}

/**
 * Decode the stored vector of a row. SA4E-467: the pgvector `embedding` column is the
 * canonical source (the HNSW index column); the bytea `vector` stays the fallback
 * (and the only source on SQLite).
 */
function decodeEmbedding(row: any): number[] {
  if (typeof row.embedding === 'string') return parsePgVectorLiteral(row.embedding);
  if (typeof row.vector === 'string') return JSON.parse(row.vector);
  if (!Buffer.isBuffer(row.vector)) return [];
  const buf = row.vector as Buffer;
  return Array.from(new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4));
}
/** PCA-like 2D projection: the mean of the first half vs the mean of the second half, mapped to [0, 1]. */
function projectEmbedding(embedding: number[]): { x: number; y: number } {
  const half = Math.floor(embedding.length / 2);
  let sumX = 0, sumY = 0;
  for (let j = 0; j < half; j++) { sumX += embedding[j]; sumY += embedding[j + half]; }
  return {
    x: Math.max(0, Math.min(1, +((sumX / half + 1) / 2).toFixed(3))),
    y: Math.max(0, Math.min(1, +((sumY / half + 1) / 2).toFixed(3))),
  };
}
/** Parse a vector row into 2D display coordinates using PCA-like projection. */
function parseVectorRow(
  row: any,
  index: number,
): { id: string; label: string; x: number; y: number; type: string } {
  let x = 0, y = 0;
  try {
    const embedding = decodeEmbedding(row);
    if (embedding.length >= 2) ({ x, y } = projectEmbedding(embedding));
  } catch (err) {
    // Fallback: hash-based positioning when vector parsing fails (logged — never silent)
    logger.debug({ err, entry_id: row.id }, '[kb-embeddings] vector parse failed — hash position used');
    ({ x, y } = hashPosition(row.source || row.summary || ''));
  }
  return {
    id: String(row.id),
    label: row.source || row.summary || `Entry ${index + 1}`,
    x, y,
    type: row.type || 'document',
  };
}
/** SA4E-467: true when the pgvector `embedding` column exists (PostgreSQL). */
async function hasEmbeddingColumn(): Promise<boolean> {
  if (getActiveEngine() !== 'postgresql') return false;
  const adapter = getDbAdapter();
  const row = await adapter.getAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'
        AND column_name = 'embedding'`,
  );
  return Number(row?.cnt ?? 0) > 0;
}

/** Try to get real vector embeddings from knowledge_vectors table. */
async function getVectorEmbeddings(
  limit: number,
): Promise<{ id: string; label: string; x: number; y: number; type: string }[] | null> {
  if (!(await hasTable('knowledge_vectors'))) return null;
  const adapter = getDbAdapter();

  // SA4E-467: prefer the pgvector `embedding` column; fall back to the bytea
  // `vector` (the only source on SQLite).
  const withEmbedding = await hasEmbeddingColumn();
  const vectorColumn = withEmbedding ? 'v.embedding, v.vector' : 'v.vector';
  const rows = await adapter.allAsync<any>(
    `SELECT e.id, e.source, e.summary, e.type, e.tier, ${vectorColumn}
     FROM knowledge_entries e
     INNER JOIN knowledge_vectors v ON v.entry_id = e.id
     WHERE v.vector IS NOT NULL
     ORDER BY e.created_at DESC LIMIT ?`,
    [limit],
  );

  if (rows.length === 0) return null;
  return rows.map((row, i) => parseVectorRow(row, i));
}

/**
 * Retrieve 2D embedding coordinates for KB visualization.
 * Uses real vector data when available; falls back to hash-based positions.
 * @param limit - Max entries to return
 */
export async function getKbEmbeddings(
  limit = 100,
): Promise<{
  items: { id: string; label: string; x: number; y: number; type: string }[];
  hasRealData: boolean;
}> {
  try {
    if (!(await hasTable('knowledge_entries'))) return { items: [], hasRealData: false };
    const vectorItems = await getVectorEmbeddings(limit);
    if (vectorItems) return { items: vectorItems, hasRealData: true };
    return await hashPositionedEntries(limit);
  } catch (err) {
    // A database failure must not look like "no data": log and let the caller answer with an error.
    logger.error({ err }, '[kb-embeddings] getKbEmbeddings failed');
    throw err;
  }
}
/** Fallback: hash-based positions from the knowledge_entries content. */
async function hashPositionedEntries(
  limit: number,
): Promise<{ items: { id: string; label: string; x: number; y: number; type: string }[]; hasRealData: boolean }> {
  const rows = await getDbAdapter().allAsync<any>(
    'SELECT id, source, summary, type, content FROM knowledge_entries ORDER BY created_at DESC LIMIT ?',
    [limit],
  );
  if (rows.length === 0) return { items: [], hasRealData: false };
  const items = rows.map((row, i) => {
    const { x, y } = hashPosition(row.content || row.source || row.summary || '');
    return { id: String(row.id), label: row.source || row.summary || `Entry ${i + 1}`, x, y, type: row.type || 'document' };
  });
  return { items, hasRealData: true };
}
