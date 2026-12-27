/**
 * drain-tasks.mjs — thin re-export of the drain selection + claim (SA4E-467 TDD §11, D30).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-tasks.ts.
 */
export {
  selectCandidates, countCandidates, countStaleVectorRows, claim, processBatch, makeRunner, loadDrainEmbedder,
} from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-tasks.ts';
