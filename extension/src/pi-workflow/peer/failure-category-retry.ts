/**
 * SA4E-445 Bug #2 — the retry DECISION the coordinator must see.
 */
import type { WorkerFailureCategory } from './failure-category-types.js';

/**
 * SA4E-445 Bug #2 — the retry DECISION the coordinator must see.
 *
 * A circuit-breaker trip is a worker-side STRATEGY failure (doom loop,
 * repeated empty search) — never a role/permission problem — so resending the
 * SAME task reproduces it. Fixed vocabulary: safe to show across tabs and to
 * log, so the coordinator stops guessing ("governance issue with that role").
 * @param category - The classified category
 */
export function retryGuidance(category: WorkerFailureCategory): string {
  switch (category) {
    case 'CIRCUIT_BREAKER_REPETITIVE_LOOP':
      return 'RETRY ONLY AFTER CHANGING THE TASK — the worker looped on one tool call; this is NOT a role or governance problem. Rewrite the instructions (different tool order, narrower scope) instead of resending the same task.';
    case 'CIRCUIT_BREAKER_EMPTY_SEARCH':
      return 'RETRY ONLY AFTER FIXING THE REFERENCES — the worker kept searching targets that do not exist; verify the cited files/symbols before resending.';
    case 'CIRCUIT_BREAKER_TOOL_FAILURE':
      return 'RETRY ONLY AFTER FIXING THE ROOT CAUSE — one tool kept failing; do not resend the same command unchanged.';
    case 'CIRCUIT_BREAKER_TRUNCATION':
      return 'RETRY ONLY AFTER SHRINKING THE OUTPUT — ask for a smaller result instead of the same oversized one.';
    default:
      return remainingRetryGuidance(category);
  }
}

/** The retry guidance of the non-loop categories. */
function remainingRetryGuidance(category: WorkerFailureCategory): string {
  switch (category) {
    case 'CONTEXT_OVERFLOW':
      return 'RETRY ONLY AFTER SPLITTING THE TASK — the context overflowed; narrow the scope instead of resending the same task.';
    case 'GOVERNANCE_BUDGET':
      return 'DO NOT RETRY UNCHANGED — the governance budget was exhausted; reduce the scope or wait for budget.';
    case 'WORKER_TIMEOUT':
      return 'RETRY ONLY AFTER NARROWING THE TASK — the worker hung (no progress) and was aborted; reduce the scope or split it so it can finish within the window.';
    case 'CANCELLED':
      return 'DO NOT RETRY UNCHANGED — the user cancelled this worker; decide whether to re-delegate a corrected task or stop.';
    case 'RATE_LIMITED':
      return 'RETRY AFTER WAITING — the provider rate-limited this worker (429); it already waited and retried, so resend later (or run fewer workers in parallel) once the rate-limit window resets.';
    case 'TRANSIENT_ERROR':
      return 'RETRY AFTER WAITING — a transient provider failure (timeout / network / 5xx); it already waited and retried, so resend once the provider is healthy again.';
    case 'UNKNOWN':
    default:
      return 'INSPECT THE LOCAL LOG BEFORE RETRYING — the failure category is unknown.';
  }
}
