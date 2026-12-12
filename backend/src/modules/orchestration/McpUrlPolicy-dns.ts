/**
 * McpUrlPolicy-dns — the ASYNC DNS-resolution layer of the MCP URL policy.
 * SA4E-445 NEW-08 (the DNS-rebinding residual of RES-04).
 *
 * `validateMcpUrl` is SYNCHRONOUS and classifies the LITERAL hostname only.
 * A public hostname whose A/AAAA record points at 169.254.169.254 is therefore
 * classified `public` and accepted, while the first DNS answer wins at connect
 * time — a DNS-rebinding bypass of the always-blocked class.
 *
 * This module adds an ADDITIONAL layer: it resolves the hostname and applies
 * the SAME category rules (loopback / private / blocked / public) to every
 * RESOLVED address. If ANY resolved address is in a blocked category the URL
 * is rejected.
 *
 * Deliberate, documented fail-open rules:
 * - "CANNOT RESOLVE" (no DNS server / timeout / empty answer) keeps the
 *   literal-hostname decision, so an offline deployment and the test
 *   environment keep working. It never crashes and never becomes a 500.
 * - LOOPBACK stays ALLOWED BY DEFAULT after resolution — that is an ACCEPTED
 *   RESIDUAL RISK (the primary use case is a locally running MCP server) and
 *   the escape hatch SDLC_MCP_ALLOW_LOOPBACK_URLS=0 keeps working. ONLY the
 *   always-blocked categories (link-local / cloud-metadata / ULA /
 *   unspecified) are rejected after resolution.
 */

import { lookup as dnsLookup } from 'node:dns/promises';
import {
  ALLOW_LOOPBACK_URLS_ENV,
  ALLOW_PRIVATE_URLS_ENV,
  allowsLoopbackUrls,
  allowsPrivateUrls,
  classifyMcpHost,
  validateMcpUrl,
} from './McpUrlPolicy.js';
import type { McpHostCategory, UrlViolation } from './McpUrlPolicy.js';

/** Short timeout for the DNS lookup — a slow resolver must not stall a request. */
export const MCP_DNS_LOOKUP_TIMEOUT_MS = 2000;

/** Reject a promise that does not settle within `ms` milliseconds. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DNS lookup timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

/**
 * Resolve a hostname to every A / AAAA address.
 * @param hostname the hostname (IPv6 brackets are accepted)
 * @returns the resolved addresses, or null when the hostname cannot be resolved
 */
export async function resolveMcpHostAddresses(hostname: string): Promise<string[] | null> {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return null;
  try {
    const records = await withTimeout(
      dnsLookup(host, { all: true, verbatim: true }),
      MCP_DNS_LOOKUP_TIMEOUT_MS,
    );
    if (!records || records.length === 0) return null;
    return records.map((record) => record.address);
  } catch {
    // Cannot resolve (or the lookup timed out) -> fail OPEN to the literal decision.
    return null;
  }
}

/** Build a URL-shaped string for a bare address (so the shared classifier parses it). */
function addressAsUrl(address: string): string {
  return address.includes(':') ? `http://[${address}]/` : `http://${address}/`;
}

/** Classify one resolved address with the same category rules as a literal host. */
export function classifyResolvedAddress(address: string): McpHostCategory {
  return classifyMcpHost(address, addressAsUrl(address));
}

/** The rule that applies to one resolved-address category (null when allowed). */
function validateResolvedCategory(category: McpHostCategory, address: string): UrlViolation | null {
  if (category === 'blocked') {
    return { field: 'url', message: `URL resolves to a link-local, cloud-metadata or unspecified address (${address})` };
  }
  if (category === 'loopback' && !allowsLoopbackUrls()) {
    return { field: 'url', message: `Loopback MCP server URLs are not allowed (set ${ALLOW_LOOPBACK_URLS_ENV}=1 to allow)` };
  }
  if (category === 'private' && !allowsPrivateUrls()) {
    return { field: 'url', message: `Private-network MCP server URLs are not allowed (set ${ALLOW_PRIVATE_URLS_ENV}=1 to allow)` };
  }
  return null;
}

/**
 * Apply the host-category rules to the RESOLVED addresses.
 * EVERY returned address must be acceptable — one blocked address rejects the URL.
 */
export function validateResolvedMcpAddresses(addresses: readonly string[]): UrlViolation[] {
  for (const address of addresses) {
    const violation = validateResolvedCategory(classifyResolvedAddress(address), address);
    if (violation) return [violation];
  }
  return [];
}

/**
 * Async variant of `validateMcpUrl`: the synchronous rules first, then the
 * DNS-resolution layer.
 * @param url the MCP server URL (may be undefined)
 * @returns one violation per rejected rule (empty when the URL is acceptable)
 */
export async function validateMcpUrlResolved(url?: string): Promise<UrlViolation[]> {
  const syncViolations = validateMcpUrl(url);
  if (syncViolations.length > 0) return syncViolations;
  if (!url) return [];
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return [];
  }
  const addresses = await resolveMcpHostAddresses(parsed.hostname);
  if (!addresses) return [];
  return validateResolvedMcpAddresses(addresses);
}
