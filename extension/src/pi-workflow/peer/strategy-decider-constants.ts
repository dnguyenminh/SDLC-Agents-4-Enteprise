/**
 * SA4E-445 v2.2 — the shared constants of the auto-delegation strategy decider.
 */

/** B2: pair roles with the right scopes (the scope/role pairing used to be positional and unchecked). */
export const ROLE_SCOPE_MATCHING_RULE =
  'Match roles to scopes: tests/e2e/features -> qa-agent (or dev-agent); auth/security/crypto -> security-agent; CI/docker/scripts -> devops-agent; UI/webview -> ui-agent; API/routes/contracts -> ta-agent; core architecture -> sa-agent. Never put design/business roles on test folders.\n';

/** The 9 real agent personas (validated against .code-intel/agents/*.md). */
export const KNOWN_AGENT_ROLES: readonly string[] = [
  'ba-agent',
  'ta-agent',
  'sa-agent',
  'dev-agent',
  'qa-agent',
  'security-agent',
  'devops-agent',
  'ui-agent',
  'sm-agent',
];
