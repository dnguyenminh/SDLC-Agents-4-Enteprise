/**
 * migrate-backfill.mjs — the ORDERED backfill of the migration.
 *
 * SA4E-467 (TDD §4.3, §4.6.5 G-2 (a), §12.5 T+3-4). The order is BINDING
 * and it is EXECUTED here (the operator never needs a manual `psql`):
 *
 *   columns + indexes → the model-space guard → the backfill
 *                      → build / REINDEX the HNSW index → ANALYZE
 *
 * G-2 (a) — the RE-A-2 guard runs BEFORE the first INSERT / UPSERT: the
 * corpus's distinct `model` is measured ONCE per run and a mismatch aborts
 * the whole run with ZERO rows written. The guard MUST NOT be evaluated
 * lazily per row — a partial write is a failure (TDD §13.5 W-1).
 *
 * The DDL (the `ADD COLUMN` statements) runs first because the guard MEASURES
 * the `embedding` / `needs_reindex` columns — it cannot measure a space that
 * does not exist yet. The DDL never changes the row count ⇒ the "COUNT(*) is
 * unchanged" assertion of W-1 holds.
 *
 * M12 / T+3-4 — the HNSW graph is rebuilt AFTER the backfill (`REINDEX` when
 * the index exists, `CREATE` when it does not) and the statistics are
 * refreshed (`ANALYZE`). A graph filled row-by-row is weaker than a bulk-built
 * one ⇒ skipping this step publishes a pessimistic recall.
 */
import { applyDdl, applyRows, buildAnnIndex } from './migrate-apply.mjs';
import { assertModelSpace } from '../guard/model-space.mjs';

/**
 * The backfill of the migration — the DDL, the guard, the batch writer, the
 * index rebuild and the ANALYZE.
 *
 * `options.activeModel` is the model id the backfill writes; `options.logger`
 * receives the refusal line of the guard.
 */
export async function applyBackfill(conn, plan, batchSize, options) {
  await applyDdl(conn);
  const guard = await assertModelSpace(conn.client, options.activeModel, options.logger);
  await applyRows(conn, plan, batchSize);
  // M12 / T+3-4 — the index rebuild + the ANALYZE close the sequence.
  const annIndex = await buildAnnIndex(conn);
  return { ...guard, annIndex };
}
