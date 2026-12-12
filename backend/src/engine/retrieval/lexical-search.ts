/**
 * Dual-dialect lexical search over `code_chunk_fts` (SQLite FTS5 + PostgreSQL tsvector/GIN).
 *
 * SQLite preserves exact FTS5 `MATCH` + `bm25()` behavior.
 * PostgreSQL uses `to_tsvector('simple', f.content) @@ plainto_tsquery('simple', ?)`
 * ranked by `-ts_rank(...)` (lower = better, matching bm25 sign), with an `ILIKE`
 * fallback for camelCase/symbol substrings when full-text tokens yield no hits.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { LexicalHit } from './retrieval-types.js';

function isPostgres(db: QueryDatabaseAdapter): boolean {
  return (db as unknown as { getEngine?: () => string }).getEngine?.() === 'postgresql';
}

function escapeLike(token: string): string {
  return token.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function extractFallbackTokens(raw: string): string[] {
  return raw
    .replace(/["*]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^(AND|OR|NOT)$/i.test(t))
    .slice(0, 5);
}

function normalizeHits(rows: LexicalHit[]): LexicalHit[] {
  return rows.map((r) => ({
    chunkId: r.chunkId,
    sfrId: r.sfrId,
    startLine: Number(r.startLine),
    endLine: Number(r.endLine),
    bm25Rank: Number(r.bm25Rank),
  }));
}

async function lexicalSearchSqlite(
  db: QueryDatabaseAdapter, snapshotId: string, ftsQuery: string, limit: number,
): Promise<LexicalHit[]> {
  const rows = await db.allAsync<LexicalHit>(
    `SELECT f.chunk_id AS "chunkId", c.sfr_id AS "sfrId", c.start_line AS "startLine",
            c.end_line AS "endLine", bm25(code_chunk_fts) AS "bm25Rank"
     FROM code_chunk_fts f
     JOIN code_chunk c ON c.id = f.chunk_id
     WHERE code_chunk_fts MATCH ? AND c.snapshot_id = ?
     ORDER BY "bm25Rank" LIMIT ?`,
    [ftsQuery, snapshotId, limit],
  );
  return normalizeHits(rows);
}

async function lexicalSearchPostgresFts(
  db: QueryDatabaseAdapter, snapshotId: string, query: string, limit: number,
): Promise<LexicalHit[]> {
  const rows = await db.allAsync<LexicalHit>(
    `SELECT f.chunk_id AS "chunkId", c.sfr_id AS "sfrId", c.start_line AS "startLine",
            c.end_line AS "endLine",
            -ts_rank(to_tsvector('simple', f.content), plainto_tsquery('simple', ?)) AS "bm25Rank"
     FROM code_chunk_fts f
     JOIN code_chunk c ON c.id = f.chunk_id
     WHERE c.snapshot_id = ?
       AND to_tsvector('simple', f.content) @@ plainto_tsquery('simple', ?)
     ORDER BY "bm25Rank" ASC, c.start_line ASC LIMIT ?`,
    [query, snapshotId, query, limit],
  );
  return normalizeHits(rows);
}

async function lexicalSearchPostgresLike(
  db: QueryDatabaseAdapter, snapshotId: string, query: string, limit: number,
): Promise<LexicalHit[]> {
  const tokens = extractFallbackTokens(query);
  if (tokens.length === 0) return [];
  const clauses = tokens.map(() => `f.content ILIKE ? ESCAPE '\\'`).join(' AND ');
  const params = [snapshotId, ...tokens.map((t) => `%${escapeLike(t)}%`), limit];
  const rows = await db.allAsync<LexicalHit>(
    `SELECT f.chunk_id AS "chunkId", c.sfr_id AS "sfrId", c.start_line AS "startLine",
            c.end_line AS "endLine", 0.0 AS "bm25Rank"
     FROM code_chunk_fts f
     JOIN code_chunk c ON c.id = f.chunk_id
     WHERE c.snapshot_id = ? AND (${clauses})
     ORDER BY c.start_line ASC, f.chunk_id ASC LIMIT ?`,
    params,
  );
  return normalizeHits(rows);
}

/** Run dialect-appropriate lexical search on a verified READY snapshot. */
export async function runLexicalSearch(
  db: QueryDatabaseAdapter, snapshotId: string, ftsQuery: string, limit: number,
): Promise<LexicalHit[]> {
  if (!isPostgres(db)) return lexicalSearchSqlite(db, snapshotId, ftsQuery, limit);
  const trimmed = ftsQuery.trim();
  if (!trimmed) return [];
  const ftsHits = await lexicalSearchPostgresFts(db, snapshotId, trimmed, limit);
  if (ftsHits.length > 0) return ftsHits;
  return lexicalSearchPostgresLike(db, snapshotId, trimmed, limit);
}
