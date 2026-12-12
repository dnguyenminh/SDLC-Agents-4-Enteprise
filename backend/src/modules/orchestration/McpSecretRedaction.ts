/**
 * McpSecretRedaction — masks the OTHER credential carriers of a child MCP
 * server config on every READ path. SA4E-445 NEW-09.
 *
 * `config.env` is already masked by McpEnvRedaction (NEW-01), but a child MCP
 * server also receives its credentials through three more carriers:
 * - the URL userinfo (`https://user:password@host/mcp`),
 * - the command-line arguments (`--api-key=...`, `--token=...`, `Bearer ...`),
 * - the HTTP headers (`Authorization`, `X-Api-Key`, `Cookie`, ...).
 *
 * Those carriers were returned VERBATIM by the read APIs, so a read-only
 * `MCP_ACCESS` holder could harvest every MCP credential of the deployment.
 *
 * Policy (identical to NEW-01):
 * - READ paths return `***` instead of every credential VALUE; the carrier
 *   itself (the flag name, the header name, the URL host/path) is preserved so
 *   the operator still knows WHICH server it is.
 * - WRITE paths and the SPAWN path (buildChildEnv / createTransport) keep the
 *   REAL values — the child process needs them.
 * - There is deliberately NO "reveal" endpoint. If one is ever added it must
 *   be `MCP_MANAGE`-only and audit-logged — it is NOT implemented here.
 */

/** The ONE mask constant every redacted credential carries. */
export const REDACTED_SECRET_VALUE = '***';

/** The credential carriers that are ALWAYS sensitive (exact name match). */
const SENSITIVE_EXACT_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'cookie',
  'set-cookie',
  'pat',
]);

/** The flag names whose VALUE is a credential (a per-server CLI argument). */
const SECRET_ARG_FLAGS =
  /^--?(?:api[-_]?key|apikey|access[-_]?key|token|secret|password|passwd|pat|auth|credential|client[-_]?secret|private[-_]?key|session[-_]?key)$/i;

/** A `name=value` / `name:value` argument (the name may carry leading dashes). */
const NAME_VALUE_ARG = /^([^=:]{1,64})([=:])(.*)$/s;

/** A `Bearer <token>` argument (or the value of an `Authorization:` argument). */
const BEARER_VALUE = /^(\s*bearer\s+)(.*)$/i;

/** The URL userinfo part of an absolute URL (`scheme://user:password@host`). */
const URL_USERINFO = /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/?#@]*)(@)(.*)$/;

/**
 * True when a HEADER name carries a credential.
 * The exact names are always sensitive; a name that contains `token`,
 * `secret` or `key` is sensitive too (case-insensitive).
 */
export function isSensitiveHeaderName(name: string): boolean {
  const lower = String(name).toLowerCase();
  if (SENSITIVE_EXACT_NAMES.has(lower)) return true;
  return lower.includes('token') || lower.includes('secret') || lower.includes('key');
}

/** True when an ARGUMENT name (without its leading dashes) carries a credential. */
function isSensitiveArgName(name: string): boolean {
  const lower = String(name).toLowerCase();
  if (SENSITIVE_EXACT_NAMES.has(lower)) return true;
  return SECRET_ARG_FLAGS.test(`--${lower}`);
}

/** Mask a credential value, keeping a `Bearer ` scheme when there is one. */
function maskCredentialValue(value: string): string {
  const bearer = BEARER_VALUE.exec(value);
  if (bearer) return `${bearer[1]}${REDACTED_SECRET_VALUE}`;
  return REDACTED_SECRET_VALUE;
}

/** Mask ONE argument that carries its credential inline. */
export function redactMcpArgValue(arg: string): string {
  const bearer = BEARER_VALUE.exec(arg);
  if (bearer) return `${bearer[1]}${REDACTED_SECRET_VALUE}`;
  const pair = NAME_VALUE_ARG.exec(arg);
  if (!pair) return arg;
  if (!isSensitiveArgName(pair[1].replace(/^-+/, ''))) return arg;
  return `${pair[1]}${pair[2]}${maskCredentialValue(pair[3])}`;
}

/** True when the argument is a bare credential flag (its value is the NEXT one). */
function isBareSecretFlag(arg: string): boolean {
  if (arg.includes('=') || arg.includes(':')) return false;
  const name = arg.replace(/^-+/, '');
  return name.length > 0 && isSensitiveArgName(name);
}

/**
 * Mask the credential VALUES of a command-line argument list.
 * @param args the argument list (may be undefined / malformed)
 * @returns a NEW masked list (the input is never mutated)
 */
export function redactMcpArgs(args?: string[] | null): string[] {
  if (!Array.isArray(args)) return [];
  const masked: string[] = [];
  let maskNext = false;
  for (const raw of args) {
    const arg = String(raw ?? '');
    if (maskNext) {
      masked.push(REDACTED_SECRET_VALUE);
      maskNext = false;
      continue;
    }
    masked.push(redactMcpArgValue(arg));
    maskNext = isBareSecretFlag(arg);
  }
  return masked;
}

/**
 * Mask the password of a URL userinfo (`https://user:password@host/mcp`).
 *
 * DECISION: the USERNAME is KEPT (it identifies the account, not the secret)
 * and the password is replaced by the mask. The scheme, host, port, path and
 * query are preserved byte-for-byte, so the operator still knows WHICH server
 * the URL addresses. A URL without a userinfo is returned unchanged.
 *
 * @param url the URL (may be undefined / null / malformed)
 * @returns the masked URL (the input is never mutated)
 */
export function redactMcpUrl(url?: string | null): string | null | undefined {
  if (typeof url !== 'string' || url === '') return url;
  const match = URL_USERINFO.exec(url);
  if (!match) return url;
  const [, scheme, userinfo, at, rest] = match;
  const colon = userinfo.indexOf(':');
  if (colon < 0) return url;
  return `${scheme}${userinfo.slice(0, colon)}:${REDACTED_SECRET_VALUE}${at}${rest}`;
}

/**
 * Mask the credential VALUES of a header map.
 * @param headers the header map (may be undefined / null / malformed)
 * @returns a NEW masked map (the input is never mutated)
 */
export function redactMcpHeaders(headers?: Record<string, string> | null): Record<string, string> {
  const masked: Record<string, string> = {};
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return masked;
  for (const key of Object.keys(headers)) {
    masked[key] = isSensitiveHeaderName(key) ? REDACTED_SECRET_VALUE : String(headers[key]);
  }
  return masked;
}
