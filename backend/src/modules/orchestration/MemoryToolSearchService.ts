/**
 * MemoryToolSearchService — implements ToolSearchService using mcp_tools table.
 * SA4E-53: converted to use DatabaseAdapter (async) for PostgreSQL compatibility.
 * SA4E-369 follow-up: `labels` (derived keyword surface persisted by
 * tool-ingestion) add a deterministic score boost on top of cosine similarity —
 * exact keyword hits ("jira", "drawio") no longer drown behind vector noise,
 * and rows without an embedding can still be recalled by keyword.
 */

import type { ToolSearchService, ToolSearchResult } from './ToolSearchService.js';
import { EmbeddingService } from '../../engine/parsers/embedding/EmbeddingService.js';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { Logger } from 'pino';

interface McpToolRow {
  name: string;
  description: string;
  schema_json: string;
  vector: Buffer | null;
  labels?: string | null;
}

export class MemoryToolSearchService implements ToolSearchService {
  constructor(
    /** SA4E-53: DatabaseAdapter for cross-engine async queries. */
    private readonly adapter: DatabaseAdapter,
    private readonly logger: Logger,
  ) {}

  async search(query: string, topK: number, threshold?: number): Promise<ToolSearchResult[]> {
    try {
      const scored = await this.scoreTools(query);
      // SA4E-461 IC-51 (AC2.7): the declared threshold is HONOURED — results
      // below it are filtered BEFORE the top-k slice (the handler used to
      // ignore the declared `threshold` param entirely).
      const kept = threshold !== undefined && Number.isFinite(threshold)
        ? scored.filter(r => r.score >= threshold) : scored;
      return kept.sort((a, b) => b.score - a.score).slice(0, topK);
    } catch (err) {
      // A search failure is NOT "no tools": log and rethrow so the caller reports the error.
      this.logger.error({ err, query }, 'MemoryToolSearchService: vector search failed');
      throw err;
    }
  }
  /** Score every registered tool: cosine similarity of the query vector + the label keyword boost. */
  private async scoreTools(query: string): Promise<ToolSearchResult[]> {
    const embedding = EmbeddingService.getInstance();
    const queryVector = await embedding.generateEmbedding(query);
    // Tokenizer parity with tool-labels.tokensOf: underscores split
    // (`mem_ingest` → mem, ingest) so an underscored query still matches the
    // underscore-free label tokens (SA4E-369 follow-up).
    const qTokens = new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? []);
    const rows = await this.adapter.allAsync<McpToolRow>(
      'SELECT name, description, schema_json, vector, labels FROM mcp_tools',
    );
    return rows.map(r => toScoredTool(r, query, queryVector, qTokens, embedding));
  }
}
/** One tool row → its search result: cosine similarity (when the row has a vector) + exact-name & label boost. */
function toScoredTool(
  r: McpToolRow, query: string, queryVector: number[], qTokens: Set<string>, embedding: EmbeddingService,
): ToolSearchResult {
  let score = 0;
  if (r.vector) {
    const floatArray = new Float32Array(r.vector.buffer, r.vector.byteOffset, r.vector.byteLength / 4);
    score = embedding.cosineSimilarity(queryVector, Array.from(floatArray));
  }
  const normQuery = query.trim().toLowerCase();
  const normName = r.name.toLowerCase();
  if (normQuery && normName === normQuery) {
    score += 1.0;
  } else if (normQuery && qTokens.size > 0 && normQuery.includes('_') && normName.includes(normQuery)) {
    score += 0.5;
  }
  score += labelBoost(qTokens, r.labels ?? '');
  return {
    name: r.name,
    description: r.description,
    schema: JSON.parse(r.schema_json) as Record<string, unknown>,
    score,
  };
}
/** Keyword-hit boost: each exact label token matched by a query token adds 0.15,
 *  capped at 0.35 — enough to outrank weak cosine noise, never a hard override. */
function labelBoost(qTokens: Set<string>, labels: string): number {
  if (!labels) return 0;
  let hits = 0;
  for (const part of labels.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (part && qTokens.has(part)) hits++;
  }
  if (hits === 0) return 0;
  return Math.min(0.35, 0.15 * hits);
}
