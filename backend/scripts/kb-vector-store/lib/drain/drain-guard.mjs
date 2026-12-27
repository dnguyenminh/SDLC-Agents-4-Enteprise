/**
 * drain-guard.mjs — thin re-export of the drain stale-text guard (SA4E-467 TDD §11.5.1a).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-guard.ts.
 */
export {
  ENTRY_NOT_FOUND_CLASS, INVALID_PAYLOAD_CLASS, HASH_PREFIX_LENGTH, evaluateStaleText, staleRowDetail,
} from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-guard.ts';
