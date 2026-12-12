/**
 * Password hashing for the admin DB (SA4E-445 / B4).
 *
 * Format (current): `pbkdf2-sha512:<iterations>:<salt-hex>:<hash-hex>`
 * Format (legacy)  : `<salt-hex>:<hash-hex>` — verified with LEGACY_ITERATIONS.
 *
 * The iteration count is part of the stored value so the cost can be raised
 * without invalidating hashes that are already stored in the database.
 */
import * as crypto from 'crypto';

/** OWASP-recommended iteration count for PBKDF2-HMAC-SHA512. */
const ITERATIONS = 210_000;
/** Iteration count used by the legacy `salt:hash` format. */
const LEGACY_ITERATIONS = 10_000;
/** Derived key length in bytes (128 hex chars). */
const KEY_LENGTH = 64;
/** Digest used by PBKDF2. */
const DIGEST = 'sha512';
/** Algorithm tag of the current hash format. */
const ALGO = 'pbkdf2-sha512';

/** A stored password hash split into its parts. */
interface ParsedHash {
  iterations: number;
  salt: string;
  hash: string;
}

/** Parse a stored hash; null when the value is malformed. */
function parseStored(stored: string): ParsedHash | null {
  if (!stored) return null;
  const parts = stored.split(':');
  if (parts.length === 4 && parts[0] === ALGO) {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations <= 0) return null;
    return { iterations, salt: parts[2], hash: parts[3] };
  }
  if (parts.length === 2) {
    return { iterations: LEGACY_ITERATIONS, salt: parts[0], hash: parts[1] };
  }
  return null;
}

/** Derive the PBKDF2 key for one password / salt / iteration triple. */
function derive(password: string, salt: string, iterations: number): Buffer {
  return crypto.pbkdf2Sync(password, salt, iterations, KEY_LENGTH, DIGEST);
}

/** Constant-time compare that never throws on a length mismatch. */
function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = derive(password, salt, ITERATIONS).toString('hex');
  return `${ALGO}:${ITERATIONS}:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parsed = parseStored(stored);
  if (!parsed || !parsed.salt || !parsed.hash) return false;
  const expected = Buffer.from(parsed.hash, 'hex');
  // A corrupted / non-hex stored hash decodes to a different length.
  if (expected.length !== KEY_LENGTH) return false;
  return safeEqual(expected, derive(password, parsed.salt, parsed.iterations));
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
