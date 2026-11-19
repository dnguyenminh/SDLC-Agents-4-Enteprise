/**
 * SA4E-420 — Hybrid (BM25 + vector, RRF) candidate ranking for search_symbols.
 * Filters (kind / path_filter) are applied while collecting candidates, so a
 * page is never short just because top-ranked hits were filtered out later.
 */
import pino from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { SnapshotRetrievalService } from '../retrieval/snapshot-retrieval.js';
import { fuseRankedList, type HybridHit } from '../retrieval/retrieval-types.js';
import type { SearchSymbolsArgs, SymbolEntry } from './tool-context.js';

/** Logger for the optional vector path (exported so tests can observe warnings). */
export const vectorFailureLogger = pino({ name: 'core-tools-vector' });

/** Distinct failure reasons already reported (a permanently unwired embedder must not warn on every search). */
const reportedVectorFailures = new Set<string>();

/** Embedding model used for the query vector (must match the snapshot's embedding_set). */
export interface EmbedModel { key: string; version: string }
export const DEFAULT_EMBED_MODEL: EmbedModel = { key: 'local-minilm', version: '1.0' };

/** Upper bound on candidates fetched while filtering (keeps worst case bounded). */
const MAX_CANDIDATES = 500;
/** Over-fetch factor when a filter may discard candidates. */
const OVERFETCH = 4;

export interface SearchDeps {
  db: QueryDatabaseAdapter;
  retrieval: SnapshotRetrievalService;
  embedFn: (text: string) => Buffer | Promise<Buffer>;
  model: EmbedModel | (() => EmbedModel);
}

async function resolveEntries(deps: SearchDeps, snapshotId: string, chunkIds: string[]): Promise<SymbolEntry[]> {
  if (chunkIds.length === 0) return [];
  const rows = await deps.db.allAsync<any>(
    `SELECT c.id AS chunk_id, c.symbol_id, s.name, s.kind, s.signature, s.start_line, s.end_line,
            f.relative_path, c.token_count
     FROM code_chunk c
     LEFT JOIN code_symbol s ON s.id = c.symbol_id
     LEFT JOIN source_file_revision f ON f.id = c.sfr_id
     WHERE c.snapshot_id = ? AND c.id IN (${chunkIds.map(() => '?').join(',')})`,
    [snapshotId, ...chunkIds],
  );
  const byId = new Map(rows.map((r) => [r.chunk_id as string, r]));
  return chunkIds.filter((id) => byId.has(id)).map((id) => {
    const r = byId.get(id);
    return {
      symbolId: r.symbol_id ?? r.chunk_id, chunkId: r.chunk_id, name: r.name ?? r.chunk_id,
      kind: r.kind ?? 'CHUNK', signature: r.signature ?? '', filePath: r.relative_path ?? '<external>',
      startLine: r.start_line ?? 0, endLine: r.end_line ?? 0, bodyTokens: r.token_count ?? 0,
    };
  });
}

/** Vector leg is optional: failure degrades to lexical-only but is always reported. */
async function vectorIds(deps: SearchDeps, snapshotId: string, query: string, n: number): Promise<string[] | null> {
  try {
    const q = await deps.embedFn(query);
    const model = typeof deps.model === 'function' ? deps.model() : deps.model;
    const hits = await deps.retrieval.vectorSearch(snapshotId, model.key, model.version, q, n);
    return hits.map((h) => h.chunkId);
  } catch (err) {
    const reason = (err as Error).message;
    if (!reportedVectorFailures.has(reason)) {
      reportedVectorFailures.add(reason);
      vectorFailureLogger.warn({ err, snapshotId }, '[search_symbols] vector search failed; lexical results only');
    }
    return null;
  }
}

async function rankedChunkIds(deps: SearchDeps, snapshotId: string, query: string, n: number) {
  const lexical = await deps.retrieval.lexicalSearch(snapshotId, query, n);
  const fused = new Map<string, HybridHit>();
  fuseRankedList(fused, 'lexical', lexical.map((h) => h.chunkId));
  const vec = await vectorIds(deps, snapshotId, query, n);
  if (vec) fuseRankedList(fused, 'vector', vec);
  const ids = [...fused.entries()].sort((a, b) => b[1].fusedScore - a[1].fusedScore).map(([id]) => id);
  return { ids, exhausted: lexical.length < n && (vec === null || vec.length < n) };
}

function applyFilters(entries: SymbolEntry[], args: SearchSymbolsArgs): SymbolEntry[] {
  return entries
    .filter((e) => !args.kind || e.kind.toLowerCase() === args.kind.toLowerCase())
    .filter((e) => !args.path_filter || e.filePath.includes(args.path_filter));
}

/** Collect filtered, ranked entries until `need` are available (or candidates run out). */
export async function collectFiltered(deps: SearchDeps, snapshotId: string, args: SearchSymbolsArgs, need: number) {
  const filtered = !!(args.kind || args.path_filter);
  let n = filtered ? need * OVERFETCH : need;
  for (;;) {
    const { ids, exhausted } = await rankedChunkIds(deps, snapshotId, args.query, n);
    const entries = applyFilters(await resolveEntries(deps, snapshotId, ids), args);
    if (!filtered || entries.length >= need || exhausted || n >= MAX_CANDIDATES) return entries;
    n = Math.min(n * OVERFETCH, MAX_CANDIDATES);
  }
}
