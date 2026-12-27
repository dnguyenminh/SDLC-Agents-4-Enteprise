/**
 * SA4E-445 — CONTRACT B: the 3-part standard for EVERY denial message.
 *
 * Every denied/blocked tool result MUST carry:
 *   1. `isError: true` at the TOP LEVEL — the SDK agent loop reads
 *      `result.isError`; a silent denial is invisible to the loop guards
 *      (live 2026-12-23: a 40-times-repeated failure never tripped the doom
 *      guard because the result carried no error flag);
 *   2. a message with THREE concise parts:
 *      - WHAT was blocked (the tool name / rule id),
 *      - WHY (the boundary that fired: read-only mode, sandbox policy,
 *        allowlist, scope, ...),
 *      - the VALID NEXT STEP — a clearly stated boundary/condition so the LLM
 *        can choose differently. NEVER a hard-coded tool list that becomes
 *        stale (the allowlist lives in the registry / tool schemas, not here).
 *
 * Tool-call HOOK denials (`{ block: true, reason }`) are wrapped by the SDK
 * into an isError result (pi-agent-core `agent-loop.js` →
 * `createErrorToolResult`), so their `reason` must still satisfy the 3-part
 * standard and carry {@link NEXT_STEP_MARKER}.
 */

/** The marker every standardized denial carries (the next-step part). */
export const NEXT_STEP_MARKER = 'Next:';

/** The three parts of a standardized denial message. */
export interface DenialParts {
  /** WHAT was blocked — the tool name and/or the rule id. */
  what: string;
  /** WHY — the boundary that fired (read-only mode, sandbox policy, ...). */
  why: string;
  /** The valid next step — a boundary/condition, never a stale tool list. */
  nextStep: string;
}

/** A top-level `isError: true` tool result carrying a formatted denial. */
export interface DenialToolResult {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
  details: Record<string, unknown>;
}

/** Format the three parts into ONE model-facing message. */
export function formatDenial(parts: DenialParts): string {
  return `${parts.what} — ${parts.why} ${NEXT_STEP_MARKER} ${parts.nextStep}`;
}

/**
 * Build a denial TOOL RESULT: `isError: true` top-level + the 3-part message +
 * a machine-readable `details` payload (the rule/error id the guards scan).
 */
export function denialToolResult(parts: DenialParts, details?: Record<string, unknown>): DenialToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: formatDenial(parts) }],
    details: { ...(details ?? {}), denial: true },
  };
}

/** True when a denial text carries the standardized next-step guidance. */
export function hasNextStepGuidance(text: unknown): boolean {
  return typeof text === 'string' && text.includes(NEXT_STEP_MARKER);
}

/**
 * The invariant check of one denial text (invariant-test + scorecard use):
 * non-empty AND carries the next-step marker. A silent denial fails this.
 */
export function isWellFormedDenial(text: unknown): boolean {
  return typeof text === 'string' && text.trim().length > 0 && hasNextStepGuidance(text);
}
