/**
 * SA4E-445 Bug #3 — the safe summary line of a classified failure.
 */
import type { WorkerFailureCategory } from './failure-category-types.js';

/**
 * A short, safe summary line for the curated message.
 * Contains ONLY the category name and a fixed hint — never raw text.
 * @param category - The classified category
 */
export function categorySummary(category: WorkerFailureCategory): string {
  switch (category) {
    case 'CIRCUIT_BREAKER_REPETITIVE_LOOP':
      return 'repetitive tool loop (doom loop) — narrow the task scope or change tool strategy before retrying';
    case 'CIRCUIT_BREAKER_EMPTY_SEARCH':
      return 'repeated empty searches — the cited files or symbols may not exist; verify paths before retrying';
    case 'CIRCUIT_BREAKER_TOOL_FAILURE':
      return 'same tool kept failing — fix the root cause or switch approach before retrying';
    case 'CIRCUIT_BREAKER_TRUNCATION':
      return 'oversized output truncation loop — split the request into smaller pieces';
    default:
      return remainingSummary(category);
  }
}

/** The summary line of the non-loop categories. */
function remainingSummary(category: WorkerFailureCategory): string {
  switch (category) {
    case 'CONTEXT_OVERFLOW':
      return 'context window exceeded — reduce task scope or split into smaller sub-tasks';
    case 'GOVERNANCE_BUDGET':
      return 'governance budget exceeded — wait or reduce concurrent work';
    case 'WORKER_TIMEOUT':
      return 'worker turn exceeded the wall-clock watchdog — it hung (no progress); the task was aborted to free the coordinator';
    case 'CANCELLED':
      return 'worker was cancelled by the user — it did not fail; re-plan or re-delegate a corrected task';
    case 'RATE_LIMITED':
      return 'provider rate limit (429) — the worker waited and retried with backoff; let the rate-limit window reset before retrying';
    case 'TRANSIENT_ERROR':
      return 'transient provider error (timeout / network / 5xx) — the worker waited and retried; retry once the provider is healthy again';
    case 'UNKNOWN':
    default:
      return 'unclassified failure — inspect the local log before retrying';
  }
}
