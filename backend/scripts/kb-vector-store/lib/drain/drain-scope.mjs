/**
 * drain-scope.mjs — thin re-export of the drain scope + budget (SA4E-467 TDD §11.5).
 * SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/drain/drain-scope.ts.
 */
export {
  DRAIN_SCOPE_ALL, DRAIN_SCOPE_STALE, DRAIN_SCOPES, DRAIN_SCOPE_INVALID_CODE, DRAIN_BUDGET_INVALID_CODE,
  DEFAULT_DRAIN_LIMIT_ALL, DEFAULT_DRAIN_LIMIT_STALE, resolveDrainScope, resolveDrainBudget, scopePredicate,
  buildCandidateSql, buildCandidateCountSql, STALE_VECTOR_ROWS_SQL, applyStaleCeiling,
} from '../../../../src/modules/memory/migrations/console/executors/vector/drain/drain-scope.ts';
