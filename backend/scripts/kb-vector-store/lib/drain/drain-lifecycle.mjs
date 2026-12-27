/**
 * drain-lifecycle.mjs — thin re-export of the drain task lifecycle (SA4E-467 ST-1 … ST-5).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-lifecycle.ts.
 */
export { assertBatchModelSpace, processOne, terminateTask } from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-lifecycle.ts';
