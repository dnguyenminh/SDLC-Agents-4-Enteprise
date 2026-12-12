/**
 * McpUrlPolicy — scheme + host policy for MCP server URLs.
 * SA4E-445 RES-04 (backend-initiated SSRF residual).
 *
 * The SSE / streamable-HTTP transports do `new URL(config.url)` and hand the
 * result to fetch, so an unvalidated URL turns the backend into an SSRF proxy
 * towards loopback, RFC1918 and cloud-metadata services.
 *
 * Policy:
 * - only `http:` and `https:` are accepted (file:, ftp:, gopher:, data: ... are rejected);
 * - link-local / cloud-metadata (169.254.0.0/16, incl. 169.254.169.254),
 *   IPv6 link-local (fe80::/10), IPv6 ULA (fc00::/7) and the unspecified
 *   address are ALWAYS rejected;
 * - RFC1918 (10/8, 172.16/12, 192.168/16) is rejected unless the operator
 *   opts in with SDLC_MCP_ALLOW_PRIVATE_URLS=1 (enterprise intranet);
 * - LOOPBACK (127.0.0.1, ::1, localhost) IS ALLOWED BY DEFAULT because the
 *   primary use case of this feature IS a locally running MCP server. This is
 *   a deliberate, documented trade-off (accepted residual risk). A hardened
 *   deployment sets SDLC_MCP_ALLOW_LOOPBACK_URLS=0 to forbid it.
 */

import { isLoopbackUrl, validateExternalUrl } from '../../server/middleware/url-validator.js';

/** Operator opt-in that allows RFC1918 destinations. */
export const ALLOW_PRIVATE_URLS_ENV = 'SDLC_MCP_ALLOW_PRIVATE_URLS';

/** Operator opt-out that forbids loopback destinations. */
export const ALLOW_LOOPBACK_URLS_ENV = 'SDLC_MCP_ALLOW_LOOPBACK_URLS';

/** A rejected MCP server URL. Mirrors McpConfigService's ValidationError. */
export interface UrlViolation {
  field: string;
  message: string;
}

/** How a destination host is classified before the operator toggles apply. */
export type McpHostCategory = 'loopback' | 'private' | 'blocked' | 'public';

/** Parse a dotted-quad IPv4 literal into its 4 octets, or null. */
function parseIpv4(host: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet >= 0 && octet <= 255) ? octets : null;
}

/** Parse an IPv6 literal into its 8 groups, or null when unparsable. */
function parseIpv6(address: string): number[] | null {
  let text = address;
  const trailingV4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (trailingV4) {
    const octets = trailingV4.slice(1).map(Number);
    if (octets.some((octet) => octet > 255)) return null;
    const high = (octets[0] << 8) | octets[1];
    const low = (octets[2] << 8) | octets[3];
    text = `${text.slice(0, trailingV4.index)}${high.toString(16)}:${low.toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  const numbers = groups.map((group) => (/^[0-9a-f]{1,4}$/i.test(group) ? parseInt(group, 16) : NaN));
  return numbers.length === 8 && numbers.every((value) => !Number.isNaN(value)) ? numbers : null;
}

/** Classify an IPv4 literal (loopback / private / always-blocked / public). */
function classifyIpv4(octets: number[]): McpHostCategory {
  const [first, second] = octets;
  if (first === 127) return 'loopback';
  if (first === 169 && second === 254) return 'blocked';
  if (first === 10) return 'private';
  if (first === 172 && second >= 16 && second <= 31) return 'private';
  if (first === 192 && second === 168) return 'private';
  if (first === 0) return 'blocked';
  return 'public';
}

/** Classify an IPv6 literal (loopback / private / always-blocked / public). */
function classifyIpv6(groups: number[]): McpHostCategory {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (groups.every((group) => group === 0)) return 'blocked';
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return 'loopback';
  if ((g0 & 0xfe00) === 0xfc00) return 'blocked';
  if ((g0 & 0xffc0) === 0xfe80) return 'blocked';
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
    return classifyIpv4([g6 >> 8, g6 & 255, g7 >> 8, g7 & 255]);
  }
  return 'public';
}

/** Classify the hostname of a parsed URL. */
export function classifyMcpHost(hostname: string, rawUrl: string): McpHostCategory {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === 'localhost.localdomain') return 'loopback';
  if (isLoopbackUrl(rawUrl)) return 'loopback';
  const octets = parseIpv4(host);
  if (octets) return classifyIpv4(octets);
  if (host.includes(':')) {
    const groups = parseIpv6(host);
    return groups ? classifyIpv6(groups) : 'blocked';
  }
  return 'public';
}

/** True when the env var holds an explicit "on" value. */
function isEnvEnabled(name: string): boolean {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

/** True when the env var holds an explicit "off" value. */
function isEnvDisabled(name: string): boolean {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  return raw === '0' || raw === 'false' || raw === 'no' || raw === 'off';
}

/** Loopback is allowed unless the operator explicitly forbids it. */
export function allowsLoopbackUrls(): boolean {
  return !isEnvDisabled(ALLOW_LOOPBACK_URLS_ENV);
}

/** RFC1918 destinations need an explicit operator opt-in. */
export function allowsPrivateUrls(): boolean {
  return isEnvEnabled(ALLOW_PRIVATE_URLS_ENV);
}

/** Validate the scheme + host of an MCP server URL. */
export function validateMcpUrl(url?: string): UrlViolation[] {
  if (!url) return [];
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return [{ field: 'url', message: 'URL must be a valid absolute URL' }];
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return [{ field: 'url', message: `URL scheme '${parsed.protocol}' is not allowed; use http:// or https://` }];
  }
  return validateMcpHost(parsed);
}

/** Apply the host-category rules to an already parsed URL. */
function validateMcpHost(parsed: URL): UrlViolation[] {
  const category = classifyMcpHost(parsed.hostname, parsed.toString());
  if (category === 'blocked') {
    return [{ field: 'url', message: 'URL must not point at a link-local, cloud-metadata or unspecified address' }];
  }
  if (category === 'loopback' && !allowsLoopbackUrls()) {
    return [{ field: 'url', message: `Loopback MCP server URLs are not allowed (set ${ALLOW_LOOPBACK_URLS_ENV}=1 to allow)` }];
  }
  if (category === 'private' && !allowsPrivateUrls()) {
    return [{ field: 'url', message: `Private-network MCP server URLs are not allowed (set ${ALLOW_PRIVATE_URLS_ENV}=1 to allow)` }];
  }
  if (category === 'public') {
    const external = validateExternalUrl(parsed.toString());
    if (!external.valid) {
      return [{ field: 'url', message: external.error ?? 'URL is not allowed' }];
    }
  }
  return [];
}
