/**
 * Unit Tests — admin-db.ts (KSA-285: Auth & Multitenant)
 * SA4E-50: All DB functions are now async — all calls must be awaited.
 */

import { describe, it, expect } from 'vitest';
import {
  hashPassword,
  verifyPassword,
} from '../admin-db.js';

// ============================================================
// 1. Password Hashing (sync — no change needed)
// ============================================================

describe('Password Hashing', () => {
  /**
   * SA4E-445 / B4 — the stored format is now VERSIONED:
   * `pbkdf2-sha512:<iterations>:<salt-hex>:<hash-hex>`.
   * The iteration count is part of the value so the cost can be raised
   * without invalidating the hashes that are already stored. The legacy
   * 2-part `salt:hash` format is still VERIFIED (10 000 iterations) —
   * see `password.b4.test.ts`.
   */
  it('hashPassword returns the versioned pbkdf2-sha512 format', () => {
    const hashed = hashPassword('testPassword123');
    const parts = hashed.split(':');
    expect(parts.length).toBe(4);
    expect(parts[0]).toBe('pbkdf2-sha512');
    expect(Number(parts[1])).toBeGreaterThanOrEqual(10000);
    expect(parts[2]!.length).toBe(32);
    expect(parts[3]!.length).toBe(128);
  });

  it('hashPassword produces different hashes for same password', () => {
    expect(hashPassword('samePassword')).not.toBe(hashPassword('samePassword'));
  });

  it('verifyPassword returns true for correct password', () => {
    const hashed = hashPassword('mySecretPass!');
    expect(verifyPassword('mySecretPass!', hashed)).toBe(true);
  });

  it('verifyPassword returns false for wrong password', () => {
    expect(verifyPassword('wrong', hashPassword('correct'))).toBe(false);
  });

  it('verifyPassword returns false for invalid stored format', () => {
    expect(verifyPassword('test', 'invalid-no-colon')).toBe(false);
    expect(verifyPassword('test', '')).toBe(false);
  });
});
