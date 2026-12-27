/**
 * SA4E-445 Bug #3 — the safe failure categories exposed to the coordinator.
 */

/** Safe, extensible failure categories exposed to the coordinator. */
export type WorkerFailureCategory =
  | 'CIRCUIT_BREAKER_REPETITIVE_LOOP'
  | 'CIRCUIT_BREAKER_EMPTY_SEARCH'
  | 'CIRCUIT_BREAKER_TOOL_FAILURE'
  | 'CIRCUIT_BREAKER_TRUNCATION'
  | 'CONTEXT_OVERFLOW'
  | 'GOVERNANCE_BUDGET'
  | 'WORKER_TIMEOUT'
  | 'CANCELLED'
  | 'RATE_LIMITED'
  | 'TRANSIENT_ERROR'
  | 'UNKNOWN';
