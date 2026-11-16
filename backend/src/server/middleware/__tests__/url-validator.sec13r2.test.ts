/**
 * SEC-13 round 2 — IPv6 / CGNAT / 0.0.0.0/8 SSRF bypasses in validateExternalHost/Url.
 * NOTE: no DNS resolution/pinning (residual risk).
 */
import { describe, it, expect } from 'vitest';
import { validateExternalHost, validateExternalUrl } from '../url-validator.js';

describe('url-validator: IPv6 + extra ranges', () => {
  it.each([
    '::1', '::', '[::1]', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:169.254.169.254',
    'fe80::1', 'febf::1', 'fc00::1', 'fd00::1', 'fdff::2',
    '100.64.0.1', '100.127.255.254', '0.0.0.0', '0.1.2.3',
  ])('blocks host %s', (h) => {
    expect(validateExternalHost(h).valid).toBe(false);
  });
  it.each(['[::ffff:7f00:1]', '[fd00::1]', '[fe80::1]', '[::]'])('blocks bracketed host %s', (h) => {
    expect(validateExternalHost(h).valid).toBe(false);
  });
  it.each(['http://[::ffff:7f00:1]/', 'http://[::ffff:a9fe:a9fe]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[::]/', 'http://100.64.0.1/', 'http://0.0.0.1/'])('blocks url %s', (u) => {
    expect(validateExternalUrl(u).valid).toBe(false);
  });
  it.each(['8.8.8.8', 'db.example.com', '100.128.0.1', '2001:4860:4860::8888', 'fcbarcelona.com'])('allows public host %s', (h) => {
    expect(validateExternalHost(h).valid).toBe(true);
  });
});

