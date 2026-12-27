/**
 * SA4E-478 AC1.8.4 (T-AC1.8-DEDICATED-04) — SsrfGuard table tests: literal IPs in every encoding, IPv6 forms,
 * URL shape, allowlist matching, DNS resolution (rebinding) with a fake resolver.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_FETCH_POLICY, isBlockedAddress, isHostAllowed, parseWebUrl, resolvePublicAddress } from '../SsrfGuard.js';
import { WebFetchError, type WebFetchPolicy } from '../models/WebIngestTypes.js';

const policy = (map: Record<string, string[]>): WebFetchPolicy => ({
  ...DEFAULT_FETCH_POLICY, sleep: async () => undefined,
  resolve: async (host) => { if (!map[host]) throw new Error('ENOTFOUND'); return map[host]; },
});

describe('isBlockedAddress — IPv4', () => {
  it.each([
    '127.0.0.1', '127.255.255.254', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '169.254.0.1', '0.0.0.0', '100.64.0.1', '192.0.0.8', '198.18.0.1', '224.0.0.1', '240.0.0.1', '255.255.255.255',
  ])('%s is blocked', (ip) => expect(isBlockedAddress(ip)).toBe(true));
  it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.255.255', '172.32.0.1', '11.0.0.1', '169.253.0.1'])('%s is public', (ip) => expect(isBlockedAddress(ip)).toBe(false));
});

describe('isBlockedAddress — IPv6', () => {
  it.each([
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '64:ff9b::7f00:1', '2002:7f00:1::1', '::127.0.0.1',
  ])('%s is blocked', (ip) => expect(isBlockedAddress(ip)).toBe(true));
  it.each(['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8'])('%s is public', (ip) => expect(isBlockedAddress(ip)).toBe(false));
  it('a string that is not an IP is never vetted as safe', () => expect(isBlockedAddress('example.com')).toBe(true));
});

describe('parseWebUrl — shape', () => {
  const p = policy({});
  it.each(['file:///etc/passwd', 'ftp://example.com/x', 'gopher://example.com', 'javascript:alert(1)', 'data:text/html,hi', 'not a url', ''])('%j is rejected', (u) => {
    expect(() => parseWebUrl(u, p)).toThrowError(WebFetchError);
  });
  it('rejects credentials and non-web ports', () => {
    expect(() => parseWebUrl('http://user:pw@example.com/', p)).toThrow(/credentials/);
    expect(() => parseWebUrl('http://example.com:22/', p)).toThrow(/port 22/);
    expect(() => parseWebUrl('http://example.com:6379/', p)).toThrow(/port 6379/);
  });
  it('accepts http/https on 80/443 (default and explicit)', () => {
    for (const u of ['http://example.com/a', 'https://example.com/a', 'http://example.com:80/a', 'https://example.com:443/']) expect(parseWebUrl(u, p).hostname).toBe('example.com');
  });
  it.each([['http://2130706433/', '127.0.0.1'], ['http://0x7f000001/', '127.0.0.1'], ['http://0177.0.0.1/', '127.0.0.1'], ['http://127.1/', '127.0.0.1'], ['http://[::1]/', '[::1]'], ['http://[::ffff:7f00:1]/', '[::ffff:7f00:1]']])(
    'the URL parser normalises %s so the address check sees the real target', async (raw, host) => {
      expect(parseWebUrl(raw, p).hostname).toBe(host);
      await expect(resolvePublicAddress(parseWebUrl(raw, p).hostname, p)).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
    });
});

describe('isHostAllowed', () => {
  const list = ['docs.example.com', '*.corp.example.org', ' Mixed.Case.IO '];
  it('exact host, wildcard subdomains only (not the apex), case-insensitive', () => {
    expect(isHostAllowed('docs.example.com', list)).toBe(true);
    expect(isHostAllowed('DOCS.EXAMPLE.COM.', list)).toBe(true);
    expect(isHostAllowed('a.b.corp.example.org', list)).toBe(true);
    expect(isHostAllowed('corp.example.org', list)).toBe(false);
    expect(isHostAllowed('mixed.case.io', list)).toBe(true);
  });
  it('look-alike hosts are not allowed', () => {
    for (const h of ['evildocs.example.com', 'docs.example.com.evil.net', 'xcorp.example.org', 'example.com', '']) expect(isHostAllowed(h, list)).toBe(false);
    expect(isHostAllowed('anything.com', [])).toBe(false);
  });
});

describe('resolvePublicAddress — DNS resolution', () => {
  it('returns the first address when ALL resolved addresses are public (the one to pin)', async () => {
    expect(await resolvePublicAddress('ok.test', policy({ 'ok.test': ['93.184.216.34', '2606:4700::1'] }))).toBe('93.184.216.34');
  });
  it('DNS rebinding: one private answer among public ones blocks the host', async () => {
    await expect(resolvePublicAddress('rebind.test', policy({ 'rebind.test': ['93.184.216.34', '169.254.169.254'] }))).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
  });
  it('a host that resolves to loopback / private is blocked after resolution', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '::1', 'fd00::1']) {
      await expect(resolvePublicAddress('internal.test', policy({ 'internal.test': [ip] }))).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
    }
  });
  it('NXDOMAIN and empty answers are explicit failures', async () => {
    await expect(resolvePublicAddress('nx.test', policy({}))).rejects.toMatchObject({ status: 'FETCH_FAILED' });
    await expect(resolvePublicAddress('empty.test', policy({ 'empty.test': [] }))).rejects.toMatchObject({ status: 'FETCH_FAILED' });
  });
});
