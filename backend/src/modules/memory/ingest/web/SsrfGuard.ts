/**
 * SA4E-478 AC1.8.4 — SsrfGuard: URL + address validation for the web fetcher.
 * The WHATWG URL parser already normalises decimal / hex / octal IPv4 hosts, so a literal host is checked
 * as an IP; a hostname is resolved and EVERY returned address must be public (strict). The caller pins the
 * validated address for the connection (no second resolution ⇒ no DNS rebinding window).
 */
import * as dns from 'dns';
import * as net from 'net';
import { WebFetchError, type WebFetchPolicy } from './models/WebIngestTypes.js';

/** IPv4 blocks that are never a valid fetch target: [base, prefix length]. */
const BLOCKED_V4: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

const v4ToInt = (ip: string): number => ip.split('.').reduce((acc, p) => acc * 256 + Number(p), 0);

/** Is an IPv4 address in a private / loopback / link-local / metadata / reserved block? */
export function isBlockedIPv4(ip: string): boolean {
  const n = v4ToInt(ip);
  return BLOCKED_V4.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    return Math.floor(n / size) === Math.floor(v4ToInt(base) / size);
  });
}

/** The 16 bytes of an IPv6 address (handles `::` and a dotted-quad tail). */
function v6Bytes(ip: string): number[] {
  const tail = ip.match(/(\d+\.\d+\.\d+\.\d+)$/);
  const normalized = tail ? `${ip.slice(0, -tail[1].length)}${pairHex(tail[1])}` : ip;
  return expandV6(normalized).flatMap((g) => [g >> 8, g & 0xff]);
}

/** `a.b.c.d` -> `hhhh:hhhh`. */
function pairHex(v4: string): string {
  const [a, b, c, d] = v4.split('.').map(Number);
  return `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
}

/** Expand `::` into eight 16-bit groups. */
function expandV6(ip: string): number[] {
  const [left, right] = ip.split('::');
  const l = left ? left.split(':') : [];
  const r = right !== undefined && right ? right.split(':') : [];
  const fill = right === undefined ? [] : Array(8 - l.length - r.length).fill('0');
  return [...l, ...fill, ...r].map((g) => parseInt(g || '0', 16));
}

/** Is an IPv6 address blocked (loopback, unspecified, ULA, link-local, multicast, doc, mapped/NAT64/6to4 of a blocked v4)? */
export function isBlockedIPv6(ip: string): boolean {
  const zoneless = ip.split('%')[0].toLowerCase();
  const b = v6Bytes(zoneless);
  const allZero = (from: number, to: number): boolean => b.slice(from, to).every((x) => x === 0);
  if (allZero(0, 15) && (b[15] === 0 || b[15] === 1)) return true; // :: and ::1
  if ((b[0] & 0xfe) === 0xfc || (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) || b[0] === 0xff) return true; // ULA, link-local, multicast
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 2001:db8::/32 documentation
  const embedded = embeddedV4(b);
  return embedded !== null && isBlockedIPv4(embedded);
}

/** The IPv4 inside an IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible, NAT64 (64:ff9b::/96) or 6to4 address. */
function embeddedV4(b: number[]): string | null {
  const dotted = (o: number): string => `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`;
  if (b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) return dotted(12);
  if (b.slice(0, 12).every((x) => x === 0)) return dotted(12);
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0)) return dotted(12);
  if (b[0] === 0x20 && b[1] === 0x02) return dotted(2);
  return null;
}

/** Is a literal IP address (v4 or v6) forbidden? A non-IP string is "blocked" (cannot be vetted). */
export function isBlockedAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIPv4(ip);
  if (kind === 6) return isBlockedIPv6(ip);
  return true;
}

/** The production policy: real DNS, public addresses only, ports 80/443. */
export const DEFAULT_FETCH_POLICY: WebFetchPolicy = {
  resolve: async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address),
  isBlockedAddress,
  allowedPorts: [80, 443],
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Parse + validate the URL shape (http/https only, no credentials, allowed port). @throws WebFetchError */
export function parseWebUrl(raw: string, policy: WebFetchPolicy): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new WebFetchError('INVALID_URL', 'not a valid absolute URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new WebFetchError('INVALID_URL', `scheme "${url.protocol}" is not allowed (http/https only)`);
  if (url.username || url.password) throw new WebFetchError('INVALID_URL', 'credentials in the URL are not allowed');
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (!policy.allowedPorts.includes(port)) throw new WebFetchError('SSRF_BLOCKED', `port ${port} is not allowed`);
  return url;
}

/** Does the host match the allowlist (exact host or `*.domain` = subdomains only)? */
export function isHostAllowed(host: string, allowlist: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return allowlist.some((entry) => {
    const e = entry.trim().toLowerCase().replace(/\.$/, '');
    if (!e) return false;
    return e.startsWith('*.') ? h.endsWith(e.slice(1)) && h.length > e.length - 1 : h === e;
  });
}

/** Resolve the host and require every address to be public. Returns the address to PIN. @throws WebFetchError */
export async function resolvePublicAddress(host: string, policy: WebFetchPolicy): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(bare) ? [bare] : await resolveOrFail(bare, policy);
  if (addresses.length === 0) throw new WebFetchError('FETCH_FAILED', 'the host did not resolve');
  const bad = addresses.find((a) => policy.isBlockedAddress(a));
  if (bad) throw new WebFetchError('SSRF_BLOCKED', 'the host resolves to a private / reserved address');
  return addresses[0];
}

async function resolveOrFail(host: string, policy: WebFetchPolicy): Promise<string[]> {
  try { return await policy.resolve(host); } catch (err) {
    throw new WebFetchError('FETCH_FAILED', `DNS resolution failed: ${(err as Error).message}`);
  }
}
