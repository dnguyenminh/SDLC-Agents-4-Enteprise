/**
 * The ANN query of the KB vector store — SA4E-467 (TDD §4.9 Q-1, §9.6).
 *
 * B-20: the read path carries the PROJECT predicate (`e.project_id = ?`). A
 * caller that supplies a project can NEVER read another project's vectors; a
 * caller without a project gets the unfiltered corpus only on the admin/benchmark
 * paths (the KB search path always passes the authenticated project).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { EMBEDDING_DIMENSIONS } from './bytea-to-vector.js';
import { toSearchHit, type AnnSearchHit, type StoreRow } from './vector-store-mapper.js';

/** The knobs of one ANN query. */
export interface AnnQueryOptions {
  limit: number;
  efSearch: number;
  model: string;
  /** B-20: the authenticated project — narrows the corpus in SQL. */
  projectId?: string;
}

/** The `SET LOCAL hnsw.ef_search` value is bounded (TDD §9.6). */
function clampEf(value: number): number {
  return Math.min(Math.max(Math.trunc(value), 10), 1000);
}

/** The hit limit is bounded (TDD §5.2). */
function clampLimit(value: number): number {
  return Math.min(Math.max(Math.trunc(value), 1), 100);
}

/** The cosine top-k statement; `model` + `dimensions` are selected so the application re-validates every row. */
function buildAnnSql(projectSql: string): string {
  return `SELECT v.entry_id, v.embedding <=> ?::vector AS distance, v.model, v.dimensions,
              e.source, e.type, e.summary
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
        WHERE v.embedding IS NOT NULL
          AND v.needs_reindex = false
          AND v.dimensions = ?
          AND v.model = ?
          ${projectSql}
        ORDER BY v.embedding <=> ?::vector
        LIMIT ?`;
}
/**
 * Run the ANN query. The `SET LOCAL` and the SELECT share ONE transaction
 * (one connection) — otherwise a pooled connection loses the knob.
 * `model` + `dimensions` are selected so the application re-validates EVERY row.
 */
export async function runAnnQuery(
  db: DatabaseAdapter, queryLiteral: string, options: AnnQueryOptions,
): Promise<AnnSearchHit[]> {
  const ef = clampEf(options.efSearch);
  const projectSql = options.projectId ? 'AND e.project_id = ?' : '';
  const params: unknown[] = [queryLiteral, EMBEDDING_DIMENSIONS, options.model];
  if (options.projectId) params.push(options.projectId);
  params.push(queryLiteral, clampLimit(options.limit));
  return db.transactionAsync(async () => {
    await db.runAsync(`SET LOCAL hnsw.ef_search = ${ef}`);
    const rows = await db.allAsync<StoreRow>(buildAnnSql(projectSql), params);
    return rows.map((row) => toSearchHit(row, 'ann'));
  });
}
