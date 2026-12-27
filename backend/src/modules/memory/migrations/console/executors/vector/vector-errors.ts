/**
 * SA4E-467 / SA4E-479 — the refusal type and helpers of the `kb:vector:*` family (moved from
 * scripts/kb-vector-store/lib/kb-vector-errors.mjs; the CLI keeps the printing and the exit).
 */
import { createHash } from 'node:crypto';

/** A refusal: one machine-readable `KB_VECTOR_*` code, ZERO writes. */
export class RefusalError extends Error {
  /** @param code refusal code @param measured measured context of the refusal */
  constructor(readonly code: string, message: string, readonly measured: Record<string, unknown> = {}) {
    super(message);
  }
}

/** Compare two `major.minor.patch` strings; returns <0, 0, >0. */
export function compareSemver(a: string, b: string): number {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** A checksum over the given rows (the idempotency guard, TDD §4.8.2). */
export function checksumOf(rows: readonly unknown[]): string {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(String(row));
  return `sha256:${hash.digest('hex')}`;
}
