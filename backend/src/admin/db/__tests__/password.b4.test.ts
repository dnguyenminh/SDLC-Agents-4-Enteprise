/**
 * SA4E-445 / B4 — the password hash is versioned, the iteration count is
 * raised, and the constant-time compare never throws on a length mismatch.
 *
 * BEFORE the fix: `salt:hash` with a FIXED 10 000 PBKDF2 iterations (the
 * OWASP floor is 210 000 for HMAC-SHA512) and a `timingSafeEqual` call
 * without a length check — a corrupted stored hash threw
 * `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`.
 */
import { describe, it, expect } from 'vitest';
import * as crypto from 'node:crypto';
import { hashPassword, verifyPassword } from '../password.js';

const LEGACY_ITERATIONS = 10_000;

/** Build a hash in the LEGACY 2-part format (`salt:hash`, 10 000 iterations). */
function legacyHash(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, LEGACY_ITERATIONS, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

describe('SA4E-445 / B4 — versioned PBKDF2 hashes', () => {
  it('stores the iteration count in the hash', () => {
    const parts = hashPassword('secret').split(':');
    expect(parts[0]).toBe('pbkdf2-sha512');
    expect(Number(parts[1])).toBeGreaterThanOrEqual(100_000);
  });

  it('still verifies a LEGACY salt:hash (10 000 iterations)', () => {
    const stored = legacyHash('old-password');
    expect(stored.split(':').length).toBe(2);
    expect(verifyPassword('old-password', stored)).toBe(true);
    expect(verifyPassword('wrong-password', stored)).toBe(false);
  });

  it('verifies a hash that was stored with a different iteration count', () => {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync('pw', salt, 50_000, 64, 'sha512').toString('hex');
    expect(verifyPassword('pw', `pbkdf2-sha512:50000:${salt}:${hash}`)).toBe(true);
  });

  it('returns FALSE (never throws) for a stored hash of a different length', () => {
    const stored = hashPassword('secret');
    const parts = stored.split(':');
    const shortHash = parts[3]!.slice(0, 64);
    expect(() => verifyPassword('secret', `${parts[0]}:${parts[1]}:${parts[2]}:${shortHash}`)).not.toThrow();
    expect(verifyPassword('secret', `${parts[0]}:${parts[1]}:${parts[2]}:${shortHash}`)).toBe(false);
  });

  it('returns FALSE for a malformed stored value', () => {
    expect(verifyPassword('secret', '')).toBe(false);
    expect(verifyPassword('secret', 'no-colon')).toBe(false);
    expect(verifyPassword('secret', 'pbkdf2-sha512:0:salt:hash')).toBe(false);
    expect(verifyPassword('secret', 'pbkdf2-sha512:notanumber:salt:hash')).toBe(false);
  });
});
