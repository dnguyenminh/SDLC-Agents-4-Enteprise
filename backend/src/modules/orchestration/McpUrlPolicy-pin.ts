/**
 * McpUrlPolicy-pin — the ADDRESS-PINNING layer of the MCP URL policy.
 * SA4E-445 NEW-11 — it closes the DNS TOCTOU of NEW-08.
 *
 * NEW-08 resolves the hostname and classifies the RESOLVED addresses, but the
 * SDK then connects BY HOSTNAME: the resolver is asked a second time and a
 * rebinding answer can differ from the validated one (the classic DNS TOCTOU).
 *
 * This module CLOSES that window: the address that was validated is the
 * address the socket connects to. Only the IP the socket dials changes — the
 * Host header and the TLS SNI stay the hostname, so the MCP server still sees
 * exactly the URL the operator configured.
 *
 * MECHANISM (verified against @modelcontextprotocol/sdk 1.32.1): both HTTP
 * transports accept `opts.fetch`, so the connect path hands them a fetch that
 * runs on an undici Agent whose `connect.lookup` always answers with the
 * validated address. The OS resolver is therefore NEVER consulted for the MCP
 * connection — a rebinding answer cannot be used.
 *
 * RESIDUAL RISKS (documented on purpose):
 * - LOOPBACK stays ALLOWED BY DEFAULT (accepted residual risk; the escape
 *   hatch SDLC_MCP_ALLOW_LOOPBACK_URLS=0 keeps working).
 * - A hostname that CANNOT be resolved fails OPEN to the literal decision
 *   (offline deployments); in that case no pin exists and the OS resolver is
 *   used — the same fail-open rule NEW-08 already documents.
 * - The pin is per connection attempt: a re-connect re-resolves and re-pins.
 *
 * DEPENDENCY NOTE: `undici` is not a declared runtime dependency of
 * backend/package.json (it is installed transitively — pi-subagents pulls it
 * in — and pinned by the backend `overrides` block). It is used ONLY for the
 * address pinning; every other path keeps using the global fetch.
 */

import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import type { UrlViolation } from './McpUrlPolicy.js';
import { resolveMcpHostAddresses, validateResolvedMcpAddresses } from './McpUrlPolicy-dns.js';

/** The validated destination of an MCP server URL. */
export interface McpPinnedTarget {
  /** The validated addresses the socket must connect to. */
  addresses: string[];
  /** The hostname that stays in the Host header and in the TLS SNI. */
  hostname: string;
}

/** The outcome of the pin resolution. */
export type McpPinResult =
  | { ok: true; target: McpPinnedTarget | null }
  | { ok: false; violations: UrlViolation[] };

/** The fetch contract the MCP SDK expects (`opts.fetch`). */
export type McpFetch = (url: string | URL, init?: Record<string, unknown>) => Promise<any>;

/** The IP family of an address (4 for IPv4, 6 for IPv6). */
function familyOf(address: string): number {
  return address.includes(':') ? 6 : 4;
}

/**
 * A `lookup` implementation that always answers with the pinned addresses.
 * The OS resolver is therefore never consulted for the MCP connection.
 */
export function createPinnedLookup(addresses: string[]): (host: string, options: any, callback: any) => void {
  return (_host, options, callback) => {
    const entries = addresses.map((address) => ({ address, family: familyOf(address) }));
    if (options?.all) { callback(null, entries); return; }
    callback(null, entries[0].address, entries[0].family);
  };
}

/**
 * Build a fetch that can ONLY connect to the pinned addresses.
 * The URL (and therefore the Host header and the TLS SNI) is unchanged.
 */
export function createPinnedMcpFetch(addresses: string[]): McpFetch {
  const agent = new Agent({ connect: { lookup: createPinnedLookup(addresses) } });
  const pinned = (url: string | URL, init?: Record<string, unknown>): Promise<any> =>
    undiciFetch(url as any, { ...(init ?? {}), dispatcher: agent } as any) as Promise<any>;
  (pinned as any).close = () => agent.close();
  return pinned as McpFetch;
}

/**
 * Resolve the hostname of an MCP server URL and pin the validated address.
 *
 * @param url the MCP server URL (may be undefined)
 * @returns `{ ok: false, violations }` when a resolved address is refused,
 *   `{ ok: true, target: null }` when there is nothing to pin (no URL, an IP
 *   literal — which cannot be rebound — or a hostname that cannot be resolved)
 *   and `{ ok: true, target }` with the validated addresses otherwise.
 */
export async function resolvePinnedMcpTarget(url?: string): Promise<McpPinResult> {
  if (!url) return { ok: true, target: null };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { ok: true, target: null }; }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || isIP(hostname) !== 0) return { ok: true, target: null };
  const addresses = await resolveMcpHostAddresses(hostname);
  if (!addresses) return { ok: true, target: null };
  const violations = validateResolvedMcpAddresses(addresses);
  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, target: { addresses, hostname } };
}
