/**
 * SEC-13/14 round 3 — DNS-resolving SSRF validation (A + AAAA, nip.io, rebinding) and NAT64/6to4.
 * dns is mocked: no network access.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const lookup = vi.fn();
vi.mock('node:dns/promises', () => ({ lookup: (...a: unknown[]) => lookup(...a) }));

import { validateExternalHost, validateExternalHostResolved, validateExternalUrlResolved } from '../url-validator.js';

const addr = (...a: string[]) => a.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

beforeEach(() => lookup.mockReset());

describe('sync: NAT64 / 6to4 / mapped literals', () => {
  it.each(['64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '64:ff9b::8.8.8.8', '2002:7f00:1::', '2002:a9fe:a9fe::1', '2002::1',
    '::ffff:10.0.0.5', '::ffff:c0a8:1'])('blocks %s', (h) => {
    expect(validateExternalHost(h).valid).toBe(false);
  });
  it('still allows public IPv6 and mapped public IPv4', () => {
    expect(validateExternalHost('2001:4860:4860::8888').valid).toBe(true);
    expect(validateExternalHost('::ffff:8.8.8.8').valid).toBe(true);
  });
});

describe('DNS-resolving validation', () => {
  it('blocks foo.127.0.0.1.nip.io (resolves to loopback)', async () => {
    lookup.mockResolvedValue(addr('127.0.0.1'));
    expect((await validateExternalHostResolved('foo.127.0.0.1.nip.io')).valid).toBe(false);
  });
  it('blocks a name resolving to metadata 169.254.169.254', async () => {
    lookup.mockResolvedValue(addr('169.254.169.254'));
    expect((await validateExternalHostResolved('metadata.attacker.test')).valid).toBe(false);
  });
  it('blocks when ANY address is private (public A + private AAAA)', async () => {
    lookup.mockResolvedValue(addr('8.8.8.8', '::ffff:7f00:1'));
    expect((await validateExternalHostResolved('mixed.attacker.test')).valid).toBe(false);
  });
  it.each(['64:ff9b::7f00:1', '2002:7f00:1::', 'fd00::1', 'fe80::1', '::1'])('blocks name resolving to %s', async (ip) => {
    lookup.mockResolvedValue(addr(ip));
    expect((await validateExternalHostResolved('v6.attacker.test')).valid).toBe(false);
  });
  it('requests all records (A and AAAA)', async () => {
    lookup.mockResolvedValue(addr('8.8.8.8'));
    await validateExternalHostResolved('db.example.com');
    expect(lookup).toHaveBeenCalledWith('db.example.com', expect.objectContaining({ all: true }));
  });
  it('allows a name resolving only to public addresses and returns them for pinning', async () => {
    lookup.mockResolvedValue(addr('8.8.8.8', '2001:4860:4860::8888'));
    const r = await validateExternalHostResolved('db.example.com');
    expect(r.valid).toBe(true);
    expect(r.addresses).toEqual(['8.8.8.8', '2001:4860:4860::8888']);
  });
  it('rebinding: each call re-resolves, second answer private is rejected', async () => {
    lookup.mockResolvedValueOnce(addr('8.8.8.8')).mockResolvedValueOnce(addr('127.0.0.1'));
    expect((await validateExternalHostResolved('rebind.attacker.test')).valid).toBe(true);
    expect((await validateExternalHostResolved('rebind.attacker.test')).valid).toBe(false);
  });
  it('fails closed on DNS error or empty answer', async () => {
    lookup.mockRejectedValueOnce(new Error('ENOTFOUND'));
    expect((await validateExternalHostResolved('nx.example.test')).valid).toBe(false);
    lookup.mockResolvedValueOnce([]);
    expect((await validateExternalHostResolved('empty.example.test')).valid).toBe(false);
  });
  it('literal private IP is rejected without DNS', async () => {
    expect((await validateExternalHostResolved('10.0.0.5')).valid).toBe(false);
    expect(lookup).not.toHaveBeenCalled();
  });
  it('URL variant resolves hostname', async () => {
    lookup.mockResolvedValue(addr('127.0.0.1'));
    expect((await validateExternalUrlResolved('https://x.127.0.0.1.nip.io/v1')).valid).toBe(false);
    lookup.mockResolvedValue(addr('8.8.8.8'));
    expect((await validateExternalUrlResolved('https://api.example.com/v1')).valid).toBe(true);
  });
});
