/**
 * SA4E-479 — PlanHasher: canonical-JSON SHA-256 and a constant-time compare (TDD 6.1).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { PlanHashInput } from '../models/PlanRecord.js';
import { canonicalJson } from '../util/canonicalJson.js';

/** Hash-format version, bumped if the input shape changes. */
const HASH_VERSION = 1;

/** SHA-256 (hex) over the canonical JSON of the plan input. */
export function computePlanHash(input: PlanHashInput): string {
  return createHash('sha256').update(canonicalJson({ v: HASH_VERSION, ...input })).digest('hex');
}

/** SHA-256 (hex) of an ordered statement list (the effects checksum). */
export function checksumStatements(statements: readonly string[]): string {
  return createHash('sha256').update(canonicalJson(statements)).digest('hex');
}

/** Constant-time equality of two hex hashes; false when the lengths differ. */
export function hashesEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}
