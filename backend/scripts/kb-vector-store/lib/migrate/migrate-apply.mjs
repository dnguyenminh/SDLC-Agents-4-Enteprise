/**
 * migrate-apply.mjs — thin re-export of the WRITE side of the legacy backfill (SA4E-467).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/migrate/migrate-apply.ts.
 */
export {
  HNSW_INDEX_NAME, RECIPE_A_SQL, applyDdl, buildAnnIndex, applyRows, markStale,
  hasPendingTaskContentHash, requeueStale,
} from '../../../../src/modules/memory/migrations/console/executors/vector/migrate/migrate-apply.ts';
