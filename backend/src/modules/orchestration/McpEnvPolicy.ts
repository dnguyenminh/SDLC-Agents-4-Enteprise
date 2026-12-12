/**
 * McpEnvPolicy — loader / interpreter deny-list for per-server MCP env overrides.
 * SA4E-445 RES-01 (residual path of HIGH-01) + NEW-12 (exhaustive deny-list).
 *
 * A per-server `config.env` map is applied ON TOP of the safe parent
 * environment that reaches a stdio MCP child. Without a deny-list an override
 * can replace PATH — so a planted `node.exe` wins the bare-executable lookup
 * performed by the OS — or inject a loader variable (NODE_OPTIONS,
 * LD_PRELOAD, PYTHONSTARTUP, ...) that runs attacker code inside the
 * allowlisted interpreter.
 *
 * The policy is shared by the config-validation layer (HTTP 400) and by
 * buildChildEnv (fail-closed throw): a config that slipped past validation can
 * still never spawn a hijacked binary.
 */

/**
 * Environment variable names a per-server `config.env` MUST NOT set.
 *
 * - PATH / PATHEXT / COMSPEC / SHELL: executable + shell lookup.
 * - NODE_OPTIONS / NODE_PATH: Node loader flags and module resolution.
 * - LD_PRELOAD / LD_LIBRARY_PATH / DYLD_*: dynamic-loader injection.
 * - PYTHON* (incl. PYTHONWARNINGS, PYTHONDONTWRITEBYTECODE) / PERL5LIB / RUBY*:
 *   interpreter startup files, module paths and behaviour switches.
 * - BASH_ENV / ENV / CDPATH: shell startup files and command lookup paths.
 * - JAVA_TOOL_OPTIONS / _JAVA_OPTIONS: JVM option injection.
 * - NODE_TLS_REJECT_UNAUTHORIZED / NODE_EXTRA_CA_CERTS: the child can disable
 *   (or replace) the TLS trust store the operator believes is in force.
 * - SSL_CERT_FILE / CURL_CA_BUNDLE / REQUESTS_CA_BUNDLE / NODE_EXTRA_CA_CERTS_FILE:
 *   the same "replace the trust store" problem in the other TLS stacks.
 * - GIT_CONFIG_GLOBAL / GIT_SSL_NO_VERIFY: a replaced Git config / no TLS check.
 * - PIP_INDEX_URL / UV_INDEX_URL / UV_EXTRA_INDEX_URL: a redirected package index.
 * - PYTHONEXECUTABLE / PYTHONINSPECT / NODE_REPL_EXTERNAL_MODULE / LD_AUDIT:
 *   interpreter start-up / loader switches that bypass the allowlist.
 */
export const MCP_ENV_DENYLIST: readonly string[] = [
  'PATH',
  'PATHEXT',
  'NODE_OPTIONS',
  'NODE_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'PYTHONSTARTUP',
  'PYTHONPATH',
  'PYTHONHOME',
  'PYTHONEXECUTABLE',
  'PYTHONINSPECT',
  'PERL5LIB',
  'RUBYOPT',
  'RUBYLIB',
  'COMSPEC',
  'SHELL',
  'BASH_ENV',
  'ENV',
  'CDPATH',
  'JAVA_TOOL_OPTIONS',
  '_JAVA_OPTIONS',
  'NODE_TLS_REJECT_UNAUTHORIZED',
  'NODE_EXTRA_CA_CERTS',
  'NODE_REPL_EXTERNAL_MODULE',
  'LD_AUDIT',
  // SA4E-445 NEW-12: the deny-list was not exhaustive — these eleven were
  // measured as "accepted by BOTH layers" by the third security re-review.
  'SSL_CERT_FILE',
  'CURL_CA_BUNDLE',
  'REQUESTS_CA_BUNDLE',
  'GIT_CONFIG_GLOBAL',
  'GIT_SSL_NO_VERIFY',
  'NODE_EXTRA_CA_CERTS_FILE',
  'PIP_INDEX_URL',
  'UV_INDEX_URL',
  'UV_EXTRA_INDEX_URL',
  'PYTHONWARNINGS',
  'PYTHONDONTWRITEBYTECODE',
];

/**
 * Environment variable name PREFIXES a per-server `config.env` MUST NOT set.
 *
 * - `NPM_CONFIG_` — the npm / npx configuration family: one
 *   `npm_config_registry` override redirects every package fetch of the child.
 * - `PIP_` / `UV_` — the Python package-index families (PIP_INDEX_URL,
 *   PIP_EXTRA_INDEX_URL, UV_INDEX_URL, UV_EXTRA_INDEX_URL, ...).
 * - `GIT_CONFIG_` — the Git configuration family: GIT_CONFIG_GLOBAL points the
 *   child at a replaced global config, GIT_CONFIG_COUNT / GIT_CONFIG_KEY_n
 *   inject arbitrary Git settings.
 * - `NODE_EXTRA_CA_CERTS` — the Node trust-store family.
 * - `SSL_CERT_` / `CURL_CA_` / `REQUESTS_CA_` — the OpenSSL / curl / requests
 *   trust-store families (SSL_CERT_FILE, SSL_CERT_DIR, ...).
 *
 * DELIBERATE NON-CHOICE: there is NO `PYTHON_` / `GIT_` prefix — those
 * families are heterogeneous (PYTHONIOENCODING, GIT_AUTHOR_NAME are benign),
 * so their dangerous members are denied by EXACT name instead. Matching is
 * case-insensitive (the key is upper-cased before the test).
 */
export const MCP_ENV_DENY_PREFIXES: readonly string[] = [
  'NPM_CONFIG_',
  'PIP_',
  'UV_',
  'GIT_CONFIG_',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_',
  'CURL_CA_',
  'REQUESTS_CA_',
];

/** Environment variable names must be plain identifiers. */
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A rejected environment override. Mirrors McpConfigService's ValidationError. */
export interface EnvViolation {
  field: string;
  message: string;
}

/** Deny-list indexed by upper-case name (Windows env vars are case-insensitive). */
const DENIED_KEYS = new Set(MCP_ENV_DENYLIST.map((key) => key.toUpperCase()));

/** Deny-list prefixes indexed by upper-case prefix. */
const DENIED_PREFIXES = MCP_ENV_DENY_PREFIXES.map((prefix) => prefix.toUpperCase());

/** True when the key is a syntactically valid environment variable name. */
export function isValidEnvKey(key: string): boolean {
  return ENV_KEY_PATTERN.test(key);
}

/**
 * True when the key may never be set by a per-server MCP config.
 * Both the exact-match deny-list and the prefix deny-list are applied.
 */
export function isDeniedEnvKey(key: string): boolean {
  const upper = String(key).toUpperCase();
  if (DENIED_KEYS.has(upper)) return true;
  return DENIED_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

/** Stable message used for every denied override (pinned by the tests). */
export function deniedEnvMessage(key: string): string {
  return `Environment variable may not be overridden by an MCP server config: ${key}`;
}

/** Stable message used when an environment variable value is not a string. */
export function envValueTypeMessage(key: string): string {
  return `Environment variable value must be a string: ${key}`;
}

/**
 * Validate a per-server env map.
 * @param env the `config.env` map (may be undefined)
 * @returns one violation per rejected key (empty when every key is allowed)
 */
export function validateMcpEnv(env?: Record<string, string>): EnvViolation[] {
  const violations: EnvViolation[] = [];
  if (!env) return violations;
  for (const key of Object.keys(env)) {
    if (!isValidEnvKey(key)) {
      violations.push({ field: 'env', message: `Invalid environment variable name: ${key}` });
      continue;
    }
    if (typeof env[key] !== 'string') {
      violations.push({ field: 'env', message: envValueTypeMessage(key) });
      continue;
    }
    if (isDeniedEnvKey(key)) {
      violations.push({ field: 'env', message: deniedEnvMessage(key) });
    }
  }
  return violations;
}

/**
 * Fail-closed assertion executed right before a child process is spawned.
 * @throws Error when a key is malformed, a value is not a string, or the key is denied
 */
export function assertSafeChildEnv(env: Record<string, string> = {}): void {
  for (const [key, value] of Object.entries(env)) {
    if (!isValidEnvKey(key)) {
      throw new Error(`Invalid environment variable name: ${key}`);
    }
    if (typeof value !== 'string') {
      throw new Error(envValueTypeMessage(key));
    }
    if (isDeniedEnvKey(key)) {
      throw new Error(deniedEnvMessage(key));
    }
  }
}
