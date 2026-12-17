/**
 * KbVectorStore — the canonical KB vector store adapter — SA4E-467 (TDD §5.2).
 *
 * One row per KB entry. PostgreSQL carries BOTH the cross-engine bytea column
 * and the pgvector `embedding` column (Option A, TDD §4.1); SQLite keeps the
 * bytea/blob `vector` column as its ANN source (TDD §4.2, §4.4).
 */

import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import { EMBEDDING_DIMENSIONS } from './bytea-to-vector.js';
import {
  toKnowledgeVectorRow,
  toSearchHit,
  type AnnSearchHit,
  type ExactCandidate,
  type StoreRow,
} from './vector-store-mapper.js';
import { collectExactCandidates } from './vector-store-exact.js';
import { buildUpsertParams, buildUpsertSql } from './vector-store-sql.js';
import { assertUpsertModelSpace } from './vector-store-guard.js';
import {
  vectorRuntimeMetrics,
  type VectorRuntimeMetrics,
} from './ann-circuit-breaker.js';
import type {
  KnowledgeVectorRow,
} from './models.js';

/** The HNSW index name (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';

/** The UNIQUE index on entry_id — required by the ON CONFLICT upsert (D-2). */
export const ENTRY_UNIQUE_INDEX = 'idx_kv_entry_uidx';

/** The exact-scan candidate contract (re-exported for the read paths). */
export type { ExactCandidate } from './vector-store-mapper.js';

export class KbVectorStore {
  private readonly dialect: DialectHelper;

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly logger: Logger,
    private readonly metrics: VectorRuntimeMetrics = vectorRuntimeMetrics,
  ) {
    this.dialect = new DialectHelper(db.getEngine());
  }

  /** true when the engine can serve the pgvector ANN path. */
  get isPostgres(): boolean {
    return this.db.getEngine() === 'postgresql';
  }

  /**
   * Insert or update the canonical vector row (idempotent on entry_id).
   *
   * M5 (TDD §14.4) — this PUBLIC raw-row writer bypassed the model-space
   * guard: a second ONNX space could enter the corpus through it. It is now
   * routed through the guard (RE-A-2) like every other write path.
   *
   * @deprecated Use `persistLiveEmbedding` (`vector-writer.ts`) — the canonical
   * writer. It derives the provenance (the content hash of the embedded text)
   * and enforces the model-space guard. This method keeps the caller-supplied
   * provenance ⇒ it is a compatibility shim, not the canonical path.
   */
  async upsert(row: KnowledgeVectorRow): Promise<void> {
    await assertUpsertModelSpace(this.db, this.isPostgres, row, this.logger);
    const sql = buildUpsertSql(this.isPostgres, this.dialect.now());
    const params = buildUpsertParams(this.isPostgres, row);
    await this.db.runAsync(sql, params);
  }

  /** Read one row by entry_id (undefined when absent). */
  async findByEntryId(entryId: number): Promise<KnowledgeVectorRow | undefined> {
    const rows = await this.db.allAsync<StoreRow>(
      `SELECT entry_id, vector, model, dimensions, content_hash, source, backend_kind,
              needs_reindex, provenance_source, provenance_confidence
       FROM knowledge_vectors WHERE entry_id = ?`,
      [entryId],
    );
    if (rows.length === 0) return undefined;
    return toKnowledgeVectorRow(rows[0]);
  }

  /** Row counts grouped by provenance_source (TDD §10.2). */
  async countByProvenance(): Promise<Record<string, number>> {
    const rows = await this.db.allAsync<{ provenance_source: string | null; cnt: number }>(
      'SELECT provenance_source, COUNT(*) AS cnt FROM knowledge_vectors GROUP BY 1',
    );
    const out: Record<string, number> = {};
    for (const row of rows) out[String(row.provenance_source ?? 'null')] = Number(row.cnt);
    return out;
  }

  /** Row counts grouped by backend_kind (TDD §10.2). */
  async countByBackendKind(): Promise<Record<string, number>> {
    const rows = await this.db.allAsync<{ backend_kind: string; cnt: number }>(
      'SELECT backend_kind, COUNT(*) AS cnt FROM knowledge_vectors GROUP BY 1',
    );
    const out: Record<string, number> = {};
    for (const row of rows) out[String(row.backend_kind)] = Number(row.cnt);
    return out;
  }

  /** true when the HNSW index exists (TDD §12.4 FV-2). */
  async annIndexPresent(): Promise<boolean> {
    if (!this.isPostgres) return false;
    const row = await this.db.getAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM pg_indexes
        WHERE schemaname = current_schema() AND indexname = ?`,
      [HNSW_INDEX_NAME],
    );
    return Number(row?.cnt ?? 0) > 0;
  }

  /**
   * The indexed ANN path (TDD §4.9 Q-1). PostgreSQL only.
   *
   * The `SET LOCAL hnsw.ef_search` and the SELECT MUST run on the SAME
   * connection — otherwise a pooled connection loses the knob (TDD §9.6).
   * `model` + `dimensions` are selected so the application can re-validate
   * EVERY returned row (TDD §7.3 R-5 — defence in depth).
   */
  async annSearch(
    queryLiteral: string,
    options: { limit: number; efSearch: number; model: string },
  ): Promise<AnnSearchHit[]> {
    if (!this.isPostgres) throw new Error('ANN search requires PostgreSQL + pgvector');
    const ef = Math.min(Math.max(Math.trunc(options.efSearch), 10), 1000);
    const limit = Math.min(Math.max(Math.trunc(options.limit), 1), 100);
    return this.db.transactionAsync(async () => {
      await this.db.runAsync(`SET LOCAL hnsw.ef_search = ${ef}`);
      const rows = await this.db.allAsync<StoreRow>(
        `SELECT v.entry_id, v.embedding <=> ?::vector AS distance, v.model, v.dimensions,
                e.source, e.type, e.summary
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
         WHERE v.embedding IS NOT NULL
           AND v.needs_reindex = false
           AND v.dimensions = ?
           AND v.model = ?
         ORDER BY v.embedding <=> ?::vector
         LIMIT ?`,
        [queryLiteral, EMBEDDING_DIMENSIONS, options.model, queryLiteral, limit],
      );
      return rows.map((row) => toSearchHit(row, 'ann'));
    });
  }

  /**
   * The count of the rows the read filter EXCLUDES (AC-A.7).
   *
   * The counters are read from a dedicated count query with the SAME
   * precedence as the exact scan (the model mismatch wins).
   *
   * P2 — `COUNT(*) FILTER (...)` is PostgreSQL-only ⇒ the query THROWS on
   * SQLite. The SQLite schema has NO `embedding` column ⇒ no row can carry
   * one ⇒ both counters are genuinely zero there.
   */
  async countMismatches(
    model: string,
    dimensions: number = EMBEDDING_DIMENSIONS,
  ): Promise<{ dimension: number; model: number }> {
    if (!this.isPostgres) return { dimension: 0, model: 0 };
    const row = await this.db.getAsync<{ dimension: number; model: number }>(
      `SELECT COUNT(*) FILTER (WHERE model = ? AND dimensions <> ?) AS dimension,
              COUNT(*) FILTER (WHERE model <> ?) AS model
         FROM knowledge_vectors
        WHERE needs_reindex = false AND embedding IS NOT NULL`,
      [model, dimensions, model],
    );
    return {
      dimension: Number(row?.dimension ?? 0),
      model: Number(row?.model ?? 0),
    };
  }

  /**
   * The exact-scan candidates (TDD §4.9 Q-2) — O(N) in RAM.
   *
   * The dimension / model validation happens in the application so a mismatch
   * is SKIPPED and counted (AC-A.7), not silently filtered away by SQL.
   */
  async exactCandidates(): Promise<ExactCandidate[]> {
    const rows = await this.db.allAsync<StoreRow>(
      `SELECT v.entry_id, v.vector, v.model, v.dimensions, e.source, e.type, e.summary
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
       WHERE v.needs_reindex = false AND v.vector IS NOT NULL
       ORDER BY v.entry_id`,
    );
    return collectExactCandidates(rows, this.metrics, this.logger);
  }
}

/** The expected embedding dimensionality — re-exported for the read paths. */
export { EMBEDDING_DIMENSIONS };
