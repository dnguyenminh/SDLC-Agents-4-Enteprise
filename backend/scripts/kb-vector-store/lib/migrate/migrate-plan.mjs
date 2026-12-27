/**
 * migrate-plan.mjs — thin re-export of the READ side of the legacy backfill (SA4E-467).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/migrate/migrate-plan.ts.
 */
export { readLegacyRows, vectorStoreColumns, currentChecksum } from '../../../../src/modules/memory/migrations/console/executors/vector/migrate/migrate-plan.ts';
