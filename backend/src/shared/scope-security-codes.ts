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
} as const;
