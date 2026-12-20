/**
 * Tool-surface scope security codes + log events (SA4E-461 Wave 2, C7 lot).
 *
 * Convention follows CLI_ERROR_CODES (migrations/chunk/cli-error-codes.ts):
 * one machine-readable code per refusal mode; log events are visibility-only
 * (never error responses). Source of truth: TDD v2.2 §5.4 / §10.5.
 */

/** Machine-readable refusal codes returned to tool callers. */
export const SCOPE_SECURITY_CODES = {
  /** Caller-supplied project_id mismatches the authenticated project context. */
  ISOLATION_VIOLATION: 'ISOLATION_VIOLATION',
  /** No trusted project context (authenticated stamp absent) — fail-closed refusal. */
  PROJECT_CONTEXT_REQUIRED: 'PROJECT_CONTEXT_REQUIRED',
  /**
   * SA4E-461 FIX-461-04 (SEC-461-09): entry_id already exists — in the CALLER's
   * project OR in another project. ONE generic code + generic message for both
   * (TDD §5.7.1 pt 3): distinguishing them would be a cross-project existence
   * oracle. The existing node's metadata is NEVER returned.
   */
  ENTRY_ID_CONFLICT: 'ENTRY_ID_CONFLICT',
  /**
   * SA4E-461 FIX-461-05 (SEC-461-10): an add_edge endpoint did not resolve
   * within the caller's project — dangling OR belonging to another project.
   * ONE generic code for both (splitting = existence oracle, TDD §5.7.2 pt 3).
   */
  ENDPOINT_NOT_FOUND: 'ENDPOINT_NOT_FOUND',
} as const;

/**
 * Structured log events (visibility only — B-16 discipline: NEVER log the
 * injected values, only key/path/tool attribution).
 */
export const SCOPE_SECURITY_EVENTS = {
  /** kb_graph_query caller sent a project_id different from the trusted stamp. */
  GRAPH_SCOPE_MISMATCH: 'GRAPH_SCOPE_MISMATCH',
  /** A reserved scope key was stripped from caller args at any nesting level. */
  SCOPE_INJECTION_STRIPPED: 'SCOPE_INJECTION_STRIPPED',
  /**
   * SA4E-461 §5.7.6 pt 6: a kb-graph WRITE tool refused the call — warn with
   * attribution (tool, code, actor). Visibility parity with GRAPH_SCOPE_MISMATCH;
   * the governed audit row is the primary detection, the warn is secondary.
   */
  GRAPH_WRITE_REJECTED: 'GRAPH_WRITE_REJECTED',
} as const;
