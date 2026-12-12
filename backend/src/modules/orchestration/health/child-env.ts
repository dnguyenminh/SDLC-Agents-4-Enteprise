/**
 * child-env.ts — Explicit environment allowlist for stdio MCP child processes.
 * SA4E-445 SEC-03 (MED-02) + RES-01 (loader / interpreter deny-list).
 *
 * The stdio transport used to inherit the COMPLETE parent environment, which
 * handed KB_TOKEN_SECRET, DATABASE_URL and every provider API key to each
 * third-party MCP server. Only the non-sensitive keys below plus the
 * per-server `config.env` overrides are forwarded now. `config.env` is the
 * documented way to give a child its own token, so it must survive — but it
 * may never replace a loader / interpreter variable (RES-01).
 */

import { assertSafeChildEnv } from '../McpEnvPolicy.js';

/**
 * Non-sensitive parent variables a child process may need in order to run.
 * Deliberately small: no secrets, no database URLs, no provider credentials.
 *
 * PATH stays here because the child needs it to find its interpreter, but it
 * is NOT overridable (see McpEnvPolicy). NODE_PATH was removed: it is a Node
 * module-resolution loader variable and is not needed to run a child.
 */
export const SAFE_ENV_KEYS: readonly string[] = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'APPDATA',
  'LOCALAPPDATA',
  'LANG',
  'LC_ALL',
  'TZ',
];

export { isValidEnvKey } from '../McpEnvPolicy.js';

function collectSafeParentEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of SAFE_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/**
 * Build the environment handed to a stdio MCP child process.
 * @param overrides per-server `config.env` values (explicit, operator-managed)
 * @returns safe parent keys + validated overrides (never the full parent env)
 * @throws Error when an override key is invalid, a value is not a string, or the
 *         key is a denied loader / interpreter variable (fail-closed, RES-01)
 */
export function buildChildEnv(overrides: Record<string, string> = {}): Record<string, string> {
  // RES-01: fail closed BEFORE anything is handed to the OS. A config that
  // bypassed the validation layer still cannot hijack the child's PATH.
  assertSafeChildEnv(overrides);
  const env = collectSafeParentEnv();
  for (const [key, value] of Object.entries(overrides)) {
    env[key] = value;
  }
  return env;
}
