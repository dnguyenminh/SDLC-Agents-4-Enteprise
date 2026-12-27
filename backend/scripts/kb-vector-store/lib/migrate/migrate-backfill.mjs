/**
 * migrate-backfill.mjs — thin re-export of the ORDERED backfill (SA4E-467, G-2 (a), M12).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/migrate/migrate-backfill.ts.
 */
export { applyBackfill } from '../../../../src/modules/memory/migrations/console/executors/vector/migrate/migrate-backfill.ts';
