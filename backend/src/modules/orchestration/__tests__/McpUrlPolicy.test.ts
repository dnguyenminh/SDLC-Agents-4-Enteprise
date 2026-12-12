/**
 * SA4E-445 RES-04 — URL policy for MCP server URLs (backend-initiated SSRF).
 *
 * The SSE / streamable-HTTP transports do `new URL(config.url)` and hand the
 * result to fetch, so an unvalidated URL turns the backend into an SSRF proxy
 * towards loopback, RFC1918 and cloud-metadata services.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  ALLOW_LOOPBACK_URLS_ENV,
  ALLOW_PRIVATE_URLS_ENV,
  validateMcpUrl,
} from '../McpUrlPolicy.js';

const savedPrivate = process.env[ALLOW_PRIVATE_URLS_ENV];
const savedLoopback = process.env[ALLOW_LOOPBACK_URLS_ENV];

afterEach(() => {
  if (savedPrivate === undefined) delete process.env[ALLOW_PRIVATE_URLS_ENV];
  else process.env[ALLOW_PRIVATE_URLS_ENV] = savedPrivate;
  if (savedLoopback === undefined) delete process.env[ALLOW_LOOPBACK_URLS_ENV];
  else process.env[ALLOW_LOOPBACK_URLS_ENV] = savedLoopback;
});

describe('SA4E-445 RES-04: McpUrlPolicy scheme', () => {
  it('rejects a file: URL', () => {
    const violations = validateMcpUrl('file:///etc/passwd');
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe('url');
    expect(violations[0].message).toContain('not allowed');
  });

  it('rejects other non-http schemes', () => {
    for (const url of ['ftp://example.test/x', 'gopher://example.test/x', 'data:text/plain,hi']) {
      expect(validateMcpUrl(url)).toHaveLength(1);
    }
  });

  it('rejects a malformed URL', () => {
    expect(validateMcpUrl('not-a-url')).toHaveLength(1);
  });

  it('accepts http and https urls', () => {
    expect(validateMcpUrl('https://example.test/mcp')).toEqual([]);
    expect(validateMcpUrl('http://example.test/mcp')).toEqual([]);
  });
});

describe('SA4E-445 RES-04: McpUrlPolicy internal destinations', () => {
  it('rejects the cloud metadata address', () => {
    expect(validateMcpUrl('http://169.254.169.254/latest/meta-data/')).toHaveLength(1);
  });

  it('rejects every link-local IPv4 address', () => {
    expect(validateMcpUrl('http://169.254.1.1/')).toHaveLength(1);
  });

  it('rejects RFC1918 addresses by default', () => {
    expect(validateMcpUrl('http://10.1.2.3/')).toHaveLength(1);
    expect(validateMcpUrl('http://172.16.0.5/')).toHaveLength(1);
    expect(validateMcpUrl('http://192.168.0.5/')).toHaveLength(1);
  });

  it('allows RFC1918 when the operator opts in', () => {
    process.env[ALLOW_PRIVATE_URLS_ENV] = '1';
    expect(validateMcpUrl('http://10.1.2.3/')).toEqual([]);
    expect(validateMcpUrl('http://192.168.0.5/')).toEqual([]);
  });

  it('rejects IPv6 link-local, ULA and the unspecified address', () => {
    expect(validateMcpUrl('http://[fe80::1]/')).toHaveLength(1);
    expect(validateMcpUrl('http://[fc00::1]/')).toHaveLength(1);
    expect(validateMcpUrl('http://[::]/')).toHaveLength(1);
  });

  it('rejects the unspecified IPv4 address', () => {
    expect(validateMcpUrl('http://0.0.0.0/')).toHaveLength(1);
  });
});

describe('SA4E-445 RES-04: McpUrlPolicy loopback (accepted residual risk)', () => {
  it('allows loopback by default (local MCP servers are the primary use case)', () => {
    expect(validateMcpUrl('http://127.0.0.1:3000/mcp')).toEqual([]);
    expect(validateMcpUrl('http://localhost:3000/mcp')).toEqual([]);
    expect(validateMcpUrl('http://[::1]:3000/mcp')).toEqual([]);
  });

  it('rejects loopback when the operator forbids it', () => {
    process.env[ALLOW_LOOPBACK_URLS_ENV] = '0';
    const violations = validateMcpUrl('http://127.0.0.1:3000/mcp');
    expect(violations).toHaveLength(1);
    expect(violations[0].message).toContain(ALLOW_LOOPBACK_URLS_ENV);
  });

  it('keeps loopback allowed when the operator opts in explicitly', () => {
    process.env[ALLOW_LOOPBACK_URLS_ENV] = '1';
    expect(validateMcpUrl('http://127.0.0.1:3000/mcp')).toEqual([]);
  });
});
