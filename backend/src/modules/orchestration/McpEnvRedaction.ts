/**
 * McpEnvRedaction — masks the per-server CREDENTIALS on every READ path.
 * SA4E-445 NEW-01 (env-secret disclosure) + NEW-09 (the other carriers).
 *
 * `config.env` is the documented place for the credentials a child MCP server
 * needs (`health/child-env.ts`). The RES-01 deny-list protects the LOADER
 * variables only — it does nothing to stop the map being READ BACK over the
 * API. A read-only MCP principal (`MCP_ACCESS`, e.g. the seeded `grp-dev`)
 * could therefore harvest every MCP server credential of the deployment.
 *
 * Policy:
 * - READ paths return `env: { "GITHUB_TOKEN": "***" }` — every KEY is
 *   preserved, every VALUE is replaced by the constant mask `***`.
 * - NEW-09: the OTHER credential carriers are masked the same way — the URL
 *   userinfo password (see ./McpSecretRedaction.ts), the credential-bearing
 *   command-line arguments and the credential-bearing HTTP headers.
 * - WRITE paths and the SPAWN path (`buildChildEnv`) keep the REAL values:
 *   the credential must survive into the child process.
 * - There is deliberately NO "reveal" endpoint. If one is ever added it must
 *   be `MCP_MANAGE`-only and audit-logged — it is NOT implemented here.
 */

import {
  REDACTED_SECRET_VALUE,
  redactMcpArgs,
  redactMcpHeaders,
  redactMcpUrl,
} from './McpSecretRedaction.js';

/** The constant value every masked env entry carries. */
export const REDACTED_ENV_VALUE = REDACTED_SECRET_VALUE;

/** The NEW-09 helpers are re-exported so one import covers every carrier. */
export { REDACTED_SECRET_VALUE, redactMcpArgs, redactMcpHeaders, redactMcpUrl } from './McpSecretRedaction.js';

/**
 * Mask an env map: every key is preserved, every value replaced by `***`.
 * @param env the env map (may be undefined / null / malformed)
 * @returns a NEW masked map (the input is never mutated)
 */
export function redactMcpEnv(env?: Record<string, string> | null): Record<string, string> {
  const masked: Record<string, string> = {};
  if (!env || typeof env !== 'object' || Array.isArray(env)) return masked;
  for (const key of Object.keys(env)) masked[key] = REDACTED_ENV_VALUE;
  return masked;
}

/** The credential carriers a server config may carry (NEW-09). */
interface McpCredentialCarriers {
  env?: Record<string, string>;
  url?: string | null;
  args?: string[];
  headers?: Record<string, string>;
}

/**
 * Mask the credentials of a server config (the read model).
 * The `env` map, the URL userinfo password, the credential-bearing arguments
 * and the credential-bearing headers are masked; every other field is kept.
 * @param config the server config as persisted
 * @returns a COPY of the config with masked credentials (the input is untouched)
 */
export function redactMcpServerConfig<T extends McpCredentialCarriers>(config: T): T & { env: Record<string, string> } {
  const source = config as unknown as Record<string, unknown>;
  const masked: Record<string, unknown> = { ...source, env: redactMcpEnv(config.env) };
  if ('url' in config) masked.url = redactMcpUrl(config.url);
  if ('args' in config) masked.args = redactMcpArgs(config.args);
  if ('headers' in config) masked.headers = redactMcpHeaders(config.headers);
  return masked as unknown as T & { env: Record<string, string> };
}
