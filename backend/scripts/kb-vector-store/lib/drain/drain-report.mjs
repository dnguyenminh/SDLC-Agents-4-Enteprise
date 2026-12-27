/**
 * drain-report.mjs — thin re-export of the drain report contract (SA4E-467 TDD §11.5).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-report.ts.
 */
export {
  buildDrainReport, predictPayloadStale, addStaleCeilingWarning, addIndexWarning,
} from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-report.ts';
