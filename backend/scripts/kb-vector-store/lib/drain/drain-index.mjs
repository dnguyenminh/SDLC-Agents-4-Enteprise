/**
 * drain-index.mjs — thin re-export of the drain ANN index maintenance (SA4E-467 M4, G-6).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-index.ts.
 */
export { HNSW_INDEX_NAME, TPLUS3_4_COMMAND, rebuildAnnIndex } from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-index.ts';
