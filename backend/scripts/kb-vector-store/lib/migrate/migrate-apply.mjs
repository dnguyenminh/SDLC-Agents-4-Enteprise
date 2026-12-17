/**
 * migrate-apply.mjs — the WRITE side of the legacy bytea → pgvector backfill.
 *
 * SA4E-467 (TDD §4.5, §4.6). The DDL is idempotent (008) and the UPSERT is
 * batched (one transaction per batch). The two optional sub-modes (R-1
 * `MARK_STALE`, R-2 `REQUEUE_STALE`) are mutually exclusive — the guard lives
 * in the CLI contract.
 *
 * M12 (TDD §4.3, N6): the HNSW index is NEVER created before the backfill —
 * an index built on an empty table and filled row-by-row holds a weaker graph
 * ⇒ the published recall would be pessimistic. The order is:
 *   columns + indexes → backfill → build/REINDEX HNSW → ANALYZE.
 */
import { HASH_BACKEND_MODEL } from '../../../../src/modules/memory/vector/provenance.ts';

/** The HNSW index of the ANN (TDD §4.3). */
export const HNSW_INDEX_NAME = 'idx_kv_embedding_hnsw';

/** The 008 DDL (idempotent) — the schema the UPSERT needs. */
export async function applyDdl(conn) {
  // The `CREATE EXTENSION` is a DBA action — it is NEVER a script side effect
  // (the pre-flight refuses a target without pgvector).
  await conn.client.query(
    'ALTER TABLE knowledge_vectors ADD COLUMN IF NOT EXISTS embedding vector(384)');
  await conn.client.query(
    `ALTER TABLE knowledge_vectors
       ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS source                TEXT,
       ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
       ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
       ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
       ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
       ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await conn.client.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id)');
  await conn.client.query(
    `CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
       WHERE needs_reindex`);
  await conn.client.query('CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model)');
}

/**
 * M12 — build (or rebuild) the HNSW index AFTER the backfill.
 *
 * The index is created when it does not exist and REINDEXed when the startup
 * ensure already created it. `ANALYZE` closes the sequence.
 */
export async function buildAnnIndex(conn) {
  const startedMs = Date.now();
  // The existence check is schema-scoped: the search path of the connection
  // may contain several schemas (the test fixture keeps `public` in the path
  // for the pgvector type) ⇒ an unqualified check could find — and REINDEX —
  // an index of another schema.
  const existing = await conn.client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = $1 AND schemaname = current_schema()',
    [HNSW_INDEX_NAME]);
  const action = existing.rowCount > 0 ? 'reindexed' : 'created';
  if (action === 'reindexed') {
    await conn.client.query(`REINDEX INDEX ${HNSW_INDEX_NAME}`);
  } else {
    await conn.client.query(
      `CREATE INDEX IF NOT EXISTS ${HNSW_INDEX_NAME}
         ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
         WITH (m = 16, ef_construction = 64)`);
  }
  await conn.client.query('ANALYZE knowledge_vectors');
  return {
    indexRebuiltAfterBackfill: true,
    indexName: HNSW_INDEX_NAME,
    action,
    rebuiltAt: new Date().toISOString(),
    buildMs: Date.now() - startedMs,
  };
}

/** The UPSERT — one batch per transaction. */
export async function applyRows(conn, plan, batchSize) {
  const sql = `INSERT INTO knowledge_vectors
    (entry_id, vector, embedding, model, dimensions, content_hash, source,
     backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
    VALUES ($1, $2, $3::vector, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
    ON CONFLICT (entry_id) DO UPDATE SET
      vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
      dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
      source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
      needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
      provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;
  for (let i = 0; i < plan.length; i += batchSize) {
    const batch = plan.slice(i, i + batchSize);
    await conn.client.query('BEGIN');
    try {
      for (const row of batch) {
        await conn.client.query(sql, [
          row.entryId, row.bytes, row.embedding, row.model, row.dimensions,
          row.contentHash, row.source, row.backendKind, row.needsReindex,
          row.provenanceSource, row.provenanceConfidence,
        ]);
      }
      await conn.client.query('COMMIT');
    } catch (err) {
      await conn.client.query('ROLLBACK');
      throw err;
    }
  }
}

/**
 * R-1 — mark every row whose backend / model differs from the active ones.
 *
 * A row of the `hash` backend is relabelled to the hash pseudo-space (it
 * never carried an ONNX vector). A row of the `onnx` backend with an OLD
 * model keeps its model and its backend kind: relabelling it to `hash` would
 * destroy the provenance of a vector that really is an ONNX vector.
 */
export async function markStale(conn, activeModel) {
  const relabelled = await conn.client.query(
    `UPDATE knowledge_vectors
        SET needs_reindex = TRUE, backend_kind = 'hash', model = $1
      WHERE backend_kind <> 'onnx' AND model IS DISTINCT FROM $1`,
    [HASH_BACKEND_MODEL]);
  const quarantined = await conn.client.query(
    `UPDATE knowledge_vectors
        SET needs_reindex = TRUE
      WHERE backend_kind = 'onnx' AND model IS DISTINCT FROM $1`,
    [activeModel]);
  return relabelled.rowCount + quarantined.rowCount;
}

/** M9 — does `pending_tasks` carry the `content_hash` column? */
export async function hasPendingTaskContentHash(conn) {
  // The check is schema-scoped: the script always targets the schema of the
  // connection (the production one is `public`) ⇒ a column of another schema
  // never masks the missing migration.
  const res = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'pending_tasks'
        AND column_name = 'content_hash'`);
  return res.rowCount > 0;
}

/**
 * The canonical recipe A in its SQL form (RA-2).
 *
 * `left(coalesce(e.summary, '') || ' ' || coalesce(e.content, ''), 4000)` is the
 * SQL equivalent of the shipped helper `buildEmbeddingText(summary, content)`
 * (RA-1) under EVERY NULL combination. The `concat_ws` form is only correct
 * when BOTH columns are NOT NULL (the measured corpus has 0 NULLs, but that is
 * not a guarantee) ⇒ it is deprecated.
 */
export const RECIPE_A_SQL = "left(coalesce(e.summary, '') || ' ' || coalesce(e.content, ''), 4000)";

/**
 * R-2 — re-enqueue a `VECTOR_EMBEDDING` task per stale row (dedupe on open tasks).
 *
 * M9 (N6): the task carries the `content_hash` of the CURRENT text (recipe A)
 * so the drain can detect that the row changed; `retry_count` restarts at 0
 * and the status is `PENDING`.
 *
 * D31 / RA-3 / RA-4 — the payload text and the hash are derived from ONE
 * expression: the CTE computes `embedding_text` ONCE and the INSERT reads it
 * twice (the payload + the hash) ⇒ `pending_tasks.content_hash` is BY
 * CONSTRUCTION `sha256(payload.text)`. The shipped code computed the two
 * values with two INDEPENDENT expressions ⇒ a divergence was structurally
 * possible (and the `concat_ws` form diverged from the canonical recipe on a
 * NULL summary / content).
 */
export async function requeueStale(conn, limit) {
  const res = await conn.client.query(
    `WITH stale AS (
       SELECT v.entry_id, ${RECIPE_A_SQL} AS embedding_text
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
        WHERE v.needs_reindex = TRUE
          AND NOT EXISTS (
            SELECT 1 FROM pending_tasks t
             WHERE t.task_type = 'VECTOR_EMBEDDING'
               AND t.entry_id = v.entry_id
               AND t.status IN ('PENDING', 'PROCESSING'))
     )
     INSERT INTO pending_tasks (task_type, entry_id, status, payload, retry_count, max_retries, priority, content_hash)
     SELECT 'VECTOR_EMBEDDING', s.entry_id, 'PENDING',
            json_build_object('entry_id', s.entry_id, 'text', s.embedding_text)::text,
            0, 3, 0,
            encode(sha256(convert_to(s.embedding_text, 'UTF8')), 'hex')
       FROM stale s
      ${limit > 0 ? 'LIMIT $1' : ''}`,
    limit > 0 ? [limit] : [],
  );
  return res.rowCount;
}
