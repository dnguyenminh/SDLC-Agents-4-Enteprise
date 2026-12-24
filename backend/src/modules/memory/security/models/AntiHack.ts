/**
 * SA4E-463 anti-hack models — the result shapes of the ingress scanner, the
 * output guard and the rate limiter (AC4.1, AC4.2, AC4.9).
 */

/** The outcome of one ingress scan. The text is MARKED, never deleted. */
export interface InjectionScanResult {
  flagged: boolean;
  /** The ids of the matched injection patterns (codes, never content). */
  patterns: readonly string[];
  /** The text with every injection span wrapped as untrusted data. */
  sanitized: string;
}

/** Why an answer was blocked (codes only — safe for the audit log). */
export type OutputViolationCode =
  | 'SECRET_IN_OUTPUT' | 'SYSTEM_PROMPT_LEAK';

/** The verdict of the output guard. */
export interface OutputVerdict {
  allowed: boolean;
  violations: readonly OutputViolationCode[];
}

/** The decision of one rate-limit check. */
export interface RateLimitDecision {
  allowed: boolean;
  /** Milliseconds until one token is available again (0 when allowed). */
  retryAfterMs: number;
  remaining: number;
}

/** The maximum length of a KB / generation query (matches the generate zod schema). */
export const QUERY_MAX_LENGTH = 2000;
