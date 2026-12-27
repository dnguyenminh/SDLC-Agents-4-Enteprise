/**
 * rollback-scope.mjs — thin re-export of the SCOPED rollback of the vector store v2
 * (SA4E-467 TDD §4.8.4, review B1). SA4E-479: the logic lives in src/modules/memory/migrations/console/executors/vector/rollback/rollback-scope.ts.
 */
export {
  TICKET_PROVENANCE_SOURCES, ROLLBACK_STATEMENTS, hasProvenanceColumn, countRowsBySource,
  countLiveRows, deleteTicketRows, sourceDelta,
} from '../../../../src/modules/memory/migrations/console/executors/vector/rollback/rollback-scope.ts';
