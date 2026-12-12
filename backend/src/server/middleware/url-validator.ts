import { isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
/**
 * URL validation utilities for SSRF protection.
 * Blocks requests to private/internal IP ranges.
 *
 * Security: Finding #11 (SSRF via LLM Proxy)
 */

/** Private/internal IPv4 CIDR ranges that must be blocked. */
const BLOCKED_IPV4_RANGES = [
  { prefix: '10.', mask: 8 },
  { prefix: '127.', mask: 8 },
  { prefix: '169.254.', mask: 16 },
  { prefix: '192.168.', mask: 16 },
];

/** Check if an IPv4 address falls in 172.16.0.0/12 range. */
function isIn172Private(ip: string): boolean {
  const parts = ip.split('.');
  if (parts[0] !== '172') return false;
  const second = parseInt(parts[1], 10);
  return second >= 16 && second <= 31;
}

/** Check if a dotted-quad IPv4 string is private/internal/reserved. */
function isPrivateIpv4(ip: string): boolean {
  // Also matches lookalike names such as 127.0.0.1.evil.com (leading dotted quad) — SEC-14 behaviour kept.
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\.|$)/.exec(ip);
  if (!m) return false;
  const [a, b] = [parseInt(m[1], 10), parseInt(m[2], 10)];
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  for (const range of BLOCKED_IPV4_RANGES) {
    if (ip.startsWith(range.prefix)) return true;
  }
  return isIn172Private(ip);
}

/** Parse an IPv6 literal (no brackets, no zone) into 8 16-bit groups, or null. */
function parseIpv6(addr: string): number[] | null {
  let s = addr;
  // Trailing dotted IPv4 (::ffff:1.2.3.4) -> two hex groups
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n > 255)) return null;
    s = s.slice(0, v4.index) + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
  return nums.length === 8 && nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

/** True when an IPv6 address is unspecified, loopback, ULA, link-local or maps to a private IPv4. */
function isPrivateIpv6(addr: string): boolean {
  const g = parseIpv6(addr);
  if (!g) return true; // unparsable literal: fail closed
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if (g[0] === 0x2002) return true; // 6to4 2002::/16 embeds an arbitrary IPv4
  // NAT64 64:ff9b::/96 (RFC 6052) and local-use 64:ff9b:1::/48 (RFC 8215): can reach internal IPv4 via gateway
  if (g[0] === 0x64 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1)) return true;
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIpv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  return false;
}

/** Check if a hostname (IPv4/IPv6 literal, brackets allowed) is a private/internal address. */
function isPrivateIp(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (clean.includes(':')) return isPrivateIpv6(clean);
  return isPrivateIpv4(clean);
}
/** Blocked hostnames that resolve to internal addresses. */
const BLOCKED_HOSTNAMES = ['localhost', 'localhost.localdomain'];

export interface UrlValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validate a URL to prevent SSRF attacks.
 * Only allows http:// and https:// schemes.
 * Blocks private IP ranges and localhost aliases.
 */
export function validateExternalUrl(rawUrl: string): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'URL is required' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, error: 'Invalid URL format' };
  }

  // Only allow http/https schemes
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: `Scheme '${parsed.protocol}' not allowed. Use http:// or https://` };
  }

  const hostname = parsed.hostname.toLowerCase();

  // Block known localhost aliases
  if (BLOCKED_HOSTNAMES.includes(hostname)) {
    return { valid: false, error: 'Localhost URLs are not allowed for external connections' };
  }

  // SEC-14: lookalike names (localhost.evil.com, x.localhost) can resolve to loopback
  if (hostname.startsWith('localhost.') || hostname.endsWith('.localhost')) {
    return { valid: false, error: 'Localhost-like hostnames are not allowed for external connections' };
  }
  // Block private IP ranges
  if (isPrivateIp(hostname)) {
    return { valid: false, error: 'Private/internal IP addresses are not allowed' };
  }

  return { valid: true };
}

/** Exact loopback hostnames (compared against URL.hostname, never by regex/prefix). */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * SEC-14: true only when the URL's parsed hostname is exactly a loopback name.
 * localhost.evil.com and 127.0.0.1.evil.com return false.
 */
export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(rawUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * SEC-13: validate a bare host (DB host) with the same SSRF rules as URLs.
 * Blocks loopback, link-local (169.254.x.x), RFC1918 and localhost aliases.
 */
export function validateExternalHost(host: string): UrlValidationResult {
  const trimmed = (host ?? '').trim();
  if (!trimmed) return { valid: false, error: 'Host is required' };
  const bracketed = trimmed.includes(':') && !trimmed.startsWith('[') ? '[' + trimmed + ']' : trimmed;
  return validateExternalUrl('http://' + bracketed);
}
/** Result of a DNS-resolving validation; ddresses are the vetted IPs (use them to connect = pinning). */
export interface ResolvedValidationResult extends UrlValidationResult {
  addresses?: string[];
}

/**
 * SEC-13/14: resolve A + AAAA and reject if ANY address is private/loopback/link-local/metadata/NAT64/6to4.
 * Fails closed on DNS error or empty answer. Resolution happens on every call (no cache), so call it
 * immediately before connecting; connect to ddresses[0] where TLS/SNI allows (DNS-rebinding pinning).
 */
async function resolveAndCheck(hostname: string): Promise<ResolvedValidationResult> {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (isIP(clean)) return { valid: true, addresses: [clean] };
  let records: { address: string }[];
  try {
    records = await dnsLookup(clean, { all: true, verbatim: true });
  } catch {
    return { valid: false, error: 'Host could not be resolved' };
  }
  if (!records.length) return { valid: false, error: 'Host could not be resolved' };
  if (records.some((r) => isPrivateIp(r.address))) {
    return { valid: false, error: 'Host resolves to a private/internal address' };
  }
  return { valid: true, addresses: records.map((r) => r.address) };
}

/** Async variant of validateExternalHost that also validates every resolved IP. */
export async function validateExternalHostResolved(host: string): Promise<ResolvedValidationResult> {
  const syntactic = validateExternalHost(host);
  if (!syntactic.valid) return syntactic;
  return resolveAndCheck((host ?? '').trim());
}

/** Async variant of validateExternalUrl that also validates every resolved IP. */
export async function validateExternalUrlResolved(rawUrl: string): Promise<ResolvedValidationResult> {
  const syntactic = validateExternalUrl(rawUrl);
  if (!syntactic.valid) return syntactic;
  return resolveAndCheck(new URL(rawUrl).hostname.toLowerCase());
}