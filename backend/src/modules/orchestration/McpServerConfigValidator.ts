/**
 * McpServerConfigValidator — ONE validator for every MCP server config path.
 * SA4E-445 RES-02 (residual path of HIGH-01).
 *
 * The command allowlist used to be enforced on a single write path. The
 * SA4E-215 CRUD, the admin CRUD and the startup loader all wrote / loaded
 * configs without it. Every path now goes through this module:
 *   - McpConfigService.validateConfig   (HTTP 400 + ValidationError)
 *   - POST/PUT /api/sa4e-215/mcp/servers
 *   - POST/PUT /api/admin/mcp/servers
 *   - McpServerConfigLoader.loadAll     (startup: invalid entries are skipped)
 *   - McpClientManager.connectServer    (defence in depth before spawning)
 *
 * The RUNTIME SHAPE of `args` / `env` is validated here too: a malformed
 * value is reported as a violation (HTTP 400), it never reaches the
 * low-level allowlist / deny-list checks where it would throw a TypeError
 * and turn a client mistake into an HTTP 500.
 */

import type { ServerConfig } from './McpConfigService.js';
import { ARGS_MUST_BE_STRINGS, validateMcpCommand } from './McpCommandAllowlist.js';
import { envValueTypeMessage, validateMcpEnv } from './McpEnvPolicy.js';
import { validateMcpUrl } from './McpUrlPolicy.js';

/** A rejected MCP server config entry. Mirrors McpConfigService's ValidationError. */
export interface McpConfigViolation {
  field: string;
  message: string;
}

/** Message used when `config.args` is present but is not an array. */
const ARGS_MUST_BE_AN_ARRAY = 'Arguments must be an array of strings';

/** Message used when `config.env` is present but is not a plain object. */
const ENV_MUST_BE_AN_OBJECT = 'Environment overrides must be an object of string values';

/** Message used when a config carries BOTH a url and a command (NEW-07). */
const URL_AND_COMMAND_BOTH_SET = 'Only one of url or command may be set';

/**
 * Inspect `config.args` at runtime — the declared type is NOT enforced on an
 * untyped JSON body, so `args` can be an object, a string or a number.
 * @param args the raw `config.args` value
 * @returns one violation per rejected element (empty when the shape is valid)
 */
function validateArgsShape(args: unknown): McpConfigViolation[] {
  if (args === undefined) return [];
  if (!Array.isArray(args)) {
    return [{ field: 'args', message: ARGS_MUST_BE_AN_ARRAY }];
  }
  const violations: McpConfigViolation[] = [];
  for (const arg of args) {
    if (typeof arg !== 'string') {
      violations.push({ field: 'args', message: ARGS_MUST_BE_STRINGS });
    }
  }
  return violations;
}

/**
 * Inspect `config.env` at runtime — the declared type is NOT enforced on an
 * untyped JSON body, so `env` can be an array, a string or a number.
 * @param env the raw `config.env` value
 * @returns one violation per rejected value (empty when the shape is valid)
 */
function validateEnvShape(env: unknown): McpConfigViolation[] {
  if (env === undefined || env === null) return [];
  if (typeof env !== 'object' || Array.isArray(env)) {
    return [{ field: 'env', message: ENV_MUST_BE_AN_OBJECT }];
  }
  const violations: McpConfigViolation[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== 'string') {
      violations.push({ field: 'env', message: envValueTypeMessage(key) });
    }
  }
  return violations;
}

/**
 * Validate a full MCP server config: url, command + args and env.
 *
 * The shape of `args` / `env` is checked FIRST: a malformed value must be
 * reported as a violation (HTTP 400) and must never reach the low-level
 * allowlist / deny-list checks, where it would throw a TypeError and turn a
 * client mistake into an HTTP 500.
 *
 * NEW-07: the transport must be UNAMBIGUOUS — a config that carries both a
 * `url` and a `command` is rejected, because the runtime silently picks one
 * of them (TransportFactory) and the other one is dead configuration that an
 * operator may believe is in force.
 *
 * @param config the server config as persisted / requested
 * @returns one violation per rejected rule (empty when the config is valid)
 */
export function validateMcpServerConfig(config: ServerConfig): McpConfigViolation[] {
  const violations: McpConfigViolation[] = [];
  if (!config.url && !config.command) {
    violations.push({ field: 'url/command', message: 'Either url or command is required' });
  } else if (config.url && config.command) {
    violations.push({ field: 'url/command', message: URL_AND_COMMAND_BOTH_SET });
  }
  if (config.url) violations.push(...validateMcpUrl(config.url));
  const argsViolations = validateArgsShape(config.args);
  violations.push(...argsViolations);
  if (config.command && argsViolations.length === 0) {
    violations.push(...validateMcpCommand(config.command, config.args ?? []));
  }
  const envViolations = validateEnvShape(config.env);
  violations.push(...envViolations);
  if (envViolations.length === 0) violations.push(...validateMcpEnv(config.env));
  return violations;
}

/** One-line human readable summary of the violations (used in error messages). */
export function formatMcpConfigViolations(violations: McpConfigViolation[]): string {
  return violations.map((violation) => `${violation.field}: ${violation.message}`).join('; ');
}

/** Parse a persisted JSON array column into string[]. */
function parseJsonArray(value: unknown): string[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

/** Parse a persisted JSON object column into Record<string, string>. */
function parseJsonObject(value: unknown): Record<string, string> {
  if (typeof value !== 'string' || !value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const decoded: Record<string, string> = {};
    for (const [key, item] of Object.entries(parsed)) decoded[key] = String(item);
    return decoded;
  } catch {
    return {};
  }
}

/**
 * Decode the JSON columns of a persisted `mcp_servers` row into a ServerConfig
 * so an UPDATE can be validated against the MERGED config (not only the patch).
 */
export function decodeStoredMcpConfig(row: {
  url?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
}): ServerConfig {
  return {
    url: typeof row.url === 'string' && row.url ? row.url : undefined,
    command: typeof row.command === 'string' && row.command ? row.command : undefined,
    args: parseJsonArray(row.args),
    env: parseJsonObject(row.env),
  };
}

/**
 * Defence in depth: refuse to connect a server whose config is invalid.
 * @throws Error describing every violated rule
 */
export function assertConnectableMcpServerConfig(name: string, config: ServerConfig): void {
  const violations = validateMcpServerConfig(config);
  if (violations.length === 0) return;
  const summary = formatMcpConfigViolations(violations);
  throw new Error(`Refusing to connect MCP server '${name}': invalid configuration (${summary})`);
}
