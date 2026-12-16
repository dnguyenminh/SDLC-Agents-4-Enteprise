/**
 * Content hash — the dedupe key component — SA4E-468 (TDD §7.1.2).
 *
 * The dedupe key is `(entry_id, task_type, content_hash)`. The hash is the
 * sha256 of the CANONICAL payload: the object keys are sorted recursively so
 * two logically identical payloads always hash identically.
 *
 * OWNED BY SA4E-468.
 */
import { createHash } from 'node:crypto';

/**
 * Deterministically serialize a value with recursively sorted object keys.
 *
 * - `undefined` values are dropped (JSON.stringify already drops them, so the
 *   hash equals the hash of the stored payload)
 * - arrays keep their order (the order is semantically meaningful)
 * - the output is UTF-8 text
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + stableStringify(v)).join(',') + '}';
}

/** sha256 hex of the canonical payload — 64 lowercase hex chars. */
export function computeContentHash(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload), 'utf8').digest('hex');
}

/**
 * The hash of a STORED payload (the raw JSON text of the column).
 *
 * The stored payload is the raw `JSON.stringify`, so it is parsed and
 * re-serialized canonically to stay comparable with the new rows (TDD §7.1.3).
 * A payload that does not parse yields `''` — the empty hash is EXCLUDED from
 * the partial unique index, so an unparsable payload can never break the
 * migration (SM safety rule).
 */
export function computeContentHashFromStored(stored: string | null | undefined): string {
  if (!stored) return '';
  try {
    return computeContentHash(JSON.parse(stored));
  } catch {
    return '';
  }
}
