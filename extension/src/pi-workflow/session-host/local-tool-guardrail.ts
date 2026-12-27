/**
 * Local built-in tool sensitive-data guardrail (SA4E-483 extension).
 * 1) Checks explicit user `Deny` rules from the Tools & Approvals table (fail-closed).
 * 2) Hard-blocks sensitive file paths (`.env*`, private keys, credential files).
 * 3) Masks secrets/credentials AND PII in tool output BEFORE returning to the LLM.
 */
import * as path from 'node:path';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { isToolDeniedByUser } from './sandbox-approval-broker.js';

const SAFE_ENV_SUFFIXES = new Set(['.example', '.sample', '.template', '.dist']);

const SENSITIVE_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env($|\.)/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /^id_(rsa|ed25519|dsa|ecdsa)(\.pub)?$/i,
  /^\.(npmrc|netrc|pypirc|git-credentials|htpasswd)$/i,
  /^credentials([._-].*)?\.json$/i,
  /kubeconfig/i,
];

const SENSITIVE_PATH_SEGMENTS: readonly RegExp[] = [
  /(^|[\\/])\.aws[\\/]credentials$/i,
  /(^|[\\/])\.ssh[\\/](id_[^\\/]+|config)$/i,
  /(^|[\\/])\.docker[\\/]config\.json$/i,
];

/** True when `rawPath` targets a secret/credential file that must NOT be read/modified. */
export function isSensitiveFilePath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const normalized = rawPath.replace(/\\/g, '/').trim();
  const base = path.posix.basename(normalized);
  if (/^\.env\./i.test(base)) {
    const ext = base.slice(base.lastIndexOf('.')).toLowerCase();
    if (SAFE_ENV_SUFFIXES.has(ext)) return false;
  }
  if (SENSITIVE_FILE_PATTERNS.some((re) => re.test(base))) return true;
  return SENSITIVE_PATH_SEGMENTS.some((re) => re.test(normalized));
}

const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const AUTH_HEADER_RE = /\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{12,})/gi;
const CONN_URI_PW_RE = /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp|mssql):\/\/[^:\s/]+:)([^@\s/]+)(@)/gi;
const PREFIX_SECRET_RE = /\b(sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const KV_SECRET_RE = /((?:["']?(?:api[_-]?key|secret|client[_-]?secret|password|passwd|pwd|access[_-]?token|refresh[_-]?token|private[_-]?key|db[_-]?pass(?:word)?|token)["']?)\s*[:=]\s*)(["']?)([^"'\s,;}\n]{4,})\2/gi;

// PII detectors (carefully bounded so code/versions/ports/line numbers are preserved).
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)/g;
const LABELED_ID_RE = /((?:cccd|cmnd|ssn|social[_-]?security|national[_-]?id|id[_-]?card|citizen[_-]?id)\s*[:=#]\s*["']?)(\d{3}-\d{2}-\d{4}|\d{9}|\d{12})\b/gi;
const CARD_RE = /\b(?:\d{4}[ -]){3}\d{4}\b|\b\d{13,16}\b/g;

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Mask secrets, credentials, AND PII in text returned from local tools to the LLM. */
export function maskSensitiveText(input: string): string {
  if (!input) return input;
  let out = input
    .replace(PRIVATE_KEY_RE, '[PRIVATE_KEY_REDACTED]')
    .replace(CONN_URI_PW_RE, '$1[PASSWORD_REDACTED]$3')
    .replace(AUTH_HEADER_RE, '$1 [TOKEN_REDACTED]')
    .replace(PREFIX_SECRET_RE, '[SECRET_REDACTED]')
    .replace(JWT_RE, '[JWT_REDACTED]')
    .replace(KV_SECRET_RE, '$1$2[SECRET_REDACTED]$2')
    .replace(EMAIL_RE, '[EMAIL_REDACTED]')
    .replace(LABELED_ID_RE, '$1[ID_REDACTED]');
  // Check Luhn credit cards BEFORE phone numbers so 4-4-4-4 cards aren't partially consumed.
  out = out.replace(CARD_RE, (m) => {
    const digits = m.replace(/\D/g, '');
    return passesLuhn(digits) ? '[CARD_REDACTED]' : m;
  });
  out = out.replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[PHONE_REDACTED]' : m));
  return out;
}

function maskResultContent(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result;
  const obj = result as { content?: unknown };
  if (!Array.isArray(obj.content)) return result;
  const content = obj.content.map((item) => {
    if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'text' && typeof (item as { text?: unknown }).text === 'string') {
      return { ...(item as Record<string, unknown>), text: maskSensitiveText((item as { text: string }).text) };
    }
    return item;
  });
  return { ...(result as Record<string, unknown>), content };
}

function blockedResult(reason: string): { content: Array<{ type: 'text'; text: string }>; details: { blocked: true }; isError: true } {
  return { content: [{ type: 'text', text: `[GUARDRAIL BLOCKED] ${reason}` }], details: { blocked: true }, isError: true };
}

/** Wrap a local built-in tool with user Deny check, sensitive-path block, and PII/secret output masking. */
export function wrapBuiltInToolWithGuardrail(
  base: ToolDefinition<any, any>,
  opts?: { isDenied?: (toolName: string) => boolean },
): ToolDefinition<any, any> {
  const isDenied = opts?.isDenied ?? ((name: string) => isToolDeniedByUser(`tool:${name}`));
  return {
    ...base,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      if (isDenied(base.name)) {
        return blockedResult(`Tool '${base.name}' is denied by user policy in Tools & Approvals.`);
      }
      const p = (params ?? {}) as Record<string, unknown>;
      const targetPath = typeof p.path === 'string' ? p.path : '';
      if (targetPath && isSensitiveFilePath(targetPath)) {
        return blockedResult(`Access to sensitive file '${targetPath}' is blocked by local guardrail.`);
      }
      const result = await base.execute(toolCallId, params, signal, onUpdate, ctx);
      return maskResultContent(result) as never;
    },
  };
}

function safeCreate(fn: () => ToolDefinition<any, any> | undefined): ToolDefinition<any, any> | undefined {
  try { return fn(); } catch { return undefined; }
}

/** Build guarded local read-only built-in tools (`read`, `grep`, `find`, `ls`) to override SDK defaults. */
export function buildGuardedReadOnlyTools(
  piCoding: {
    createReadToolDefinition?: (cwd: string) => ToolDefinition<any, any>;
    createGrepToolDefinition?: (cwd: string) => ToolDefinition<any, any>;
    createFindToolDefinition?: (cwd: string) => ToolDefinition<any, any>;
    createLsToolDefinition?: (cwd: string) => ToolDefinition<any, any>;
  } | undefined,
  workspaceRoot: string,
): ToolDefinition<any, any>[] {
  const factories = [
    () => piCoding?.createReadToolDefinition?.(workspaceRoot),
    () => piCoding?.createGrepToolDefinition?.(workspaceRoot),
    () => piCoding?.createFindToolDefinition?.(workspaceRoot),
    () => piCoding?.createLsToolDefinition?.(workspaceRoot),
  ];
  const out: ToolDefinition<any, any>[] = [];
  for (const f of factories) {
    const tool = safeCreate(f);
    if (tool) out.push(wrapBuiltInToolWithGuardrail(tool));
  }
  return out;
}
