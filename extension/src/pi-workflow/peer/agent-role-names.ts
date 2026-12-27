/**
 * SA4E-445 Wave 3c — single source of truth for the 9 agent role names.
 *
 * Every production module that references a specific role name imports from
 * this file. `KNOWN_AGENT_ROLES` in `strategy-decider-constants.ts` and
 * `KNOWN_AGENT_ROLES` in `agent-catalog.ts` remain the authoritative
 * definitions for their respective consumers (the decider parser and the
 * catalog loader); this module mirrors them for cross-cutting uses that
 * would otherwise duplicate the literal list.
 */

/** The 9 agent role names, in pipeline order (matches .code-intel/agents/*.md). */
export const AGENT_ROLE_NAMES = [
  'sm-agent',
  'ba-agent',
  'ta-agent',
  'sa-agent',
  'dev-agent',
  'qa-agent',
  'security-agent',
  'devops-agent',
  'ui-agent',
] as const;

/** Set of valid role names for O(1) lookup. */
export const AGENT_ROLE_SET: ReadonlySet<string> = new Set(AGENT_ROLE_NAMES);

/** True when `s` is a known agent role name. */
export function isAgentRole(s: string): boolean {
  return AGENT_ROLE_SET.has(s);
}
