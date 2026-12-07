/**
 * SA4E-445 NEW-08 — the URL policy must resolve DNS (DNS rebinding).
 *
 * `validateMcpUrl` is SYNCHRONOUS and classifies the LITERAL hostname only, so
 * a public hostname whose A record points at 169.254.169.254 was classified
 * `public` and accepted while the first DNS answer wins at connect time.
 *
 * The async layer resolves the hostname and applies the SAME category rules to
 * every RESOLVED address. "Cannot resolve" fails OPEN to the literal decision
 * (offline / test environments have no DNS); a blocked answer never fails open.
 *
 * The DNS lookup is MOCKED — the test never touches the network.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { lookupMock } = vi.hoisted(() => ({ lookupMock: vi.fn() }));

vi.mock('node:dns/promises', () => ({
  lookup: (...args: unknown[]) => lookupMock(...args),
}));

import {
  resolveMcpHostAddresses,
  validateMcpUrlResolved,
  validateResolvedMcpAddresses,
} from '../McpUrlPolicy-dns.js';
import { ALLOW_LOOPBACK_URLS_ENV, ALLOW_PRIVATE_URLS_ENV, validateMcpUrl } from '../McpUrlPolicy.js';
import { validateMcpServerConfigAsync } from '../McpServerConfigValidator-async.js';

const savedPrivate = process.env[ALLOW_PRIVATE_URLS_ENV];
const savedLoopback = process.env[ALLOW_LOOPBACK_URLS_ENV];

/** Make the mocked resolver answer with the given addresses. */
function resolvesTo(...addresses: string[]): void {
  lookupMock.mockResolvedValue(addresses.map((address) => ({ address, family: 4 })));
}

/** Make the mocked resolver fail (the "cannot resolve" case). */
function cannotResolve(): void {
  lookupMock.mockRejectedValue(new Error('ENOTFOUND'));
}

beforeEach(() => {
  lookupMock.mockReset();
  resolvesTo('8.8.8.8');
});

afterEach(() => {
  if (savedPrivate === undefined) delete process.env[ALLOW_PRIVATE_URLS_ENV];
  else process.env[ALLOW_PRIVATE_URLS_ENV] = savedPrivate;
  if (savedLoopback === undefined) delete process.env[ALLOW_LOOPBACK_URLS_ENV];
  else process.env[ALLOW_LOOPBACK_URLS_ENV] = savedLoopback;
});

describe('SA4E-445 NEW-08: DNS resolution of an MCP server hostname', () => {
  it('accepts a hostname that resolves to loopback by default (accepted residual risk)', async () => {
    resolvesTo('127.0.0.1');
    expect(await validateMcpUrlResolved('http://rebind.test/mcp')).toEqual([]);
  });

  it('rejects a hostname that resolves to loopback when the operator forbids loopback', async () => {
    resolvesTo('127.0.0.1');
    process.env[ALLOW_LOOPBACK_URLS_ENV] = '0';
    const violations = await validateMcpUrlResolved('http://rebind.test/mcp');
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe('url');
    expect(violations[0].message).toContain(ALLOW_LOOPBACK_URLS_ENV);
  });

  it('rejects a hostname that resolves to the cloud metadata address (DNS rebinding)', async () => {
    resolvesTo('169.254.169.254');
    const violations = await validateMcpUrlResolved('http://rebind.test/latest/meta-data/');
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe('url');
    expect(violations[0].message).toContain('169.254.169.254');
  });

  it('rejects a hostname that resolves to a private address unless the operator opts in', async () => {
    resolvesTo('10.0.0.5');
    expect(await validateMcpUrlResolved('http://intranet.test/mcp')).toHaveLength(1);
    process.env[ALLOW_PRIVATE_URLS_ENV] = '1';
    expect(await validateMcpUrlResolved('http://intranet.test/mcp')).toEqual([]);
  });

  it('rejects when ANY resolved address is blocked', async () => {
    resolvesTo('8.8.8.8', '169.254.169.254');
    expect(await validateMcpUrlResolved('http://mixed.test/mcp')).toHaveLength(1);
  });

  it('falls back to the literal-hostname decision when the hostname does not resolve', async () => {
    cannotResolve();
    expect(await validateMcpUrlResolved('http://rebind.test/mcp')).toEqual([]);
  });

  it('never crashes on an unresolvable hostname', async () => {
    cannotResolve();
    await expect(validateMcpUrlResolved('http://rebind.test/mcp')).resolves.toEqual([]);
  });
});

describe('SA4E-445 NEW-08: backward compatibility of the synchronous policy', () => {
  it('keeps validateMcpUrl synchronous and literal-hostname only', () => {
    resolvesTo('169.254.169.254');
    expect(validateMcpUrl('http://rebind.test/mcp')).toEqual([]);
    expect(validateMcpUrl('http://169.254.169.254/latest/meta-data/')).toHaveLength(1);
  });

  it('keeps the sync validator rejecting a malformed URL', () => {
    expect(validateMcpUrl('not-a-url')).toHaveLength(1);
  });
});

describe('SA4E-445 NEW-08: async server-config validation', () => {
  it('rejects a config whose hostname resolves to a blocked address', async () => {
    resolvesTo('169.254.169.254');
    const violations = await validateMcpServerConfigAsync({ url: 'http://rebind.test/mcp' });
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe('url');
  });

  it('accepts a config whose hostname resolves to a public address', async () => {
    resolvesTo('8.8.8.8');
    expect(await validateMcpServerConfigAsync({ url: 'http://public.test/mcp' })).toEqual([]);
  });
});

describe('SA4E-445 NEW-08: the resolution helpers', () => {
  it('returns null when the hostname cannot be resolved', async () => {
    cannotResolve();
    expect(await resolveMcpHostAddresses('rebind.test')).toBeNull();
  });

  it('returns null when the resolver answers with an empty record set', async () => {
    lookupMock.mockResolvedValue([]);
    expect(await resolveMcpHostAddresses('rebind.test')).toBeNull();
  });

  it('classifies every resolved address with the shared category rules', () => {
    expect(validateResolvedMcpAddresses(['8.8.8.8'])).toEqual([]);
    expect(validateResolvedMcpAddresses(['169.254.169.254'])).toHaveLength(1);
    expect(validateResolvedMcpAddresses(['10.0.0.5'])).toHaveLength(1);
  });
});
