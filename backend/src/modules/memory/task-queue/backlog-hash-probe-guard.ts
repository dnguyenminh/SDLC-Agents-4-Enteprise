/**
 * The R7 probe GUARD — the fail-closed decisions — SA4E-468.
 *
 * SA4E-468 R7.1 (D33). The probe publishes EVIDENCE about the dedupe index,
 * so the evidence must be IMPOSSIBLE to fake:
 *   - a transaction that did NOT roll back ⇒ the probe REFUSES (the report
 *     would claim a rollback that did not happen);
 *   - a write that survived the probe (the counts moved, or the hashes of the
 *     probed rows changed) ⇒ the probe REFUSES (the report would be FALSE).
 *
 * The refusal carries its own machine-readable code
 * (`KB_BACKLOG_PROBE_WRITE_LEAK`) ⇒ the CLI exits with 2 and prints ONE
 * reason line — a normal report is NEVER published.
 */
import { BacklogHashRefusal } from './backlog-hash-errors.js';
import { BACKLOG_ERROR_CODES } from './backlog-cli-guards.js';
import type { ProbeViolation } from './backlog-hash-probe-experiments.js';
import type { CanonicalGroup } from './backlog-hash-types.js';

/** The counts that prove the probe left no write behind. */
export interface ProbeCounts {
  readonly rows: number;
  readonly withoutHash: number;
}

/** Did the probe leave a write behind? — the fail-closed decision (pure). */
export function isProbeLeak(
  before: ProbeCounts, after: ProbeCounts,
  hashesBefore: readonly (string | null)[], hashesAfter: readonly (string | null)[],
): boolean {
  if (after.rows !== before.rows) return true;
  if (after.withoutHash !== before.withoutHash) return true;
  return hashesAfter.some((hash, index) => hash !== hashesBefore[index]);
}

/** REFUSE when the evidence is not consistent — a report would be FALSE. */
export function assertNoLeak(
  group: CanonicalGroup, before: ProbeCounts, after: ProbeCounts,
  hashesBefore: readonly (string | null)[], hashesAfter: readonly (string | null)[],
): void {
  if (!isProbeLeak(before, after, hashesBefore, hashesAfter)) return;
  throw new BacklogHashRefusal(
    BACKLOG_ERROR_CODES.PROBE_WRITE_LEAK,
    `the probe left a write behind — its evidence would be FALSE: the counts moved `
    + `(rows ${before.rows} -> ${after.rows}, live without hash ${before.withoutHash} -> ${after.withoutHash}) `
    + `or the hashes of the probed rows changed — the group ${group.key} is REFUSED`,
    { groupKey: group.key, rowsBefore: before.rows, rowsAfter: after.rows },
  );
}

/** REFUSE when a probe transaction did NOT roll back. */
export function assertRolledBack(
  group: CanonicalGroup, update: ProbeViolation, insert: ProbeViolation,
): void {
  const broken = [update, insert]
    .filter((experiment) => experiment.executed && !experiment.rolledBack);
  if (broken.length === 0) return;
  throw new BacklogHashRefusal(
    BACKLOG_ERROR_CODES.PROBE_WRITE_LEAK,
    `a probe transaction of the group ${group.key} did NOT roll back — the evidence would be FALSE`,
    { groupKey: group.key },
  );
}

/** The reason of the probe — the two states are told apart explicitly. */
export function probeReason(
  collisionObserved: boolean, collidable: boolean,
  update: ProbeViolation, insert: ProbeViolation,
): string {
  if (collisionObserved) {
    const code = update.driverCode ?? insert.driverCode ?? 'unknown';
    return `the dedupe index rejected the duplicate of the group (${code}) — `
      + 'the probe was rolled back, ZERO write survived';
  }
  if (!collidable) {
    return 'the group is already resolved (its victim is no longer live) — the index had nothing to reject; '
      + 'the probe was rolled back, ZERO write survived';
  }
  return 'the dedupe index did NOT reject the duplicate although the group holds two live rows — '
    + 'the probe was rolled back, ZERO write survived';
}
