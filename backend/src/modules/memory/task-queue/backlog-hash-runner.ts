/**
 * The R7 runner — resolve duplicate-live → backfill `content_hash` — SA4E-468.
 *
 * TDD §7.4. The order is MANDATORY:
 *   (1) resolve the duplicate-live groups → (2) backfill `content_hash`
 *   → (3) the partial unique index becomes effective.
 * The backfill can NOT run first: writing the hashes while two rows of the
 * same group are still live raises the REAL `23505` and aborts the batch.
 *
 * SAFE BY DEFAULT: the PLAN is READ-ONLY (zero writes). The APPLY is atomic —
 * the whole pass is ONE transaction, so a failure leaves ZERO writes behind.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { findHardStopGroups, pickMovedRows, toResolvedGroup } from './backlog-hash-groups.js';
import { analyzeScope, countHashableRows, resolveLimit } from './backlog-hash-analysis.js';
import { backfillContentHash, moveDuplicateToFailed } from './backlog-hash-rows.js';
import { runInTransaction } from './backlog-hash-tx.js';
import {
  BacklogHashRefusal, DUPLICATE_RESOLUTION_PENDING, isUniqueViolation, toDuplicateResolutionPending,
} from './backlog-hash-errors.js';
import { probeDedupeIndex } from './backlog-hash-probe.js';
import { buildReport } from './backlog-hash-report-builder.js';
import type { BacklogHashOptions, CanonicalGroup } from './backlog-hash-types.js';
import type { BacklogHashReport } from './backlog-hash-report.js';

/** The PLAN — READ-ONLY, zero writes (TDD §11.4). */
export async function planBacklogHash(
  db: DatabaseAdapter, options: BacklogHashOptions, probeEnabled = false,
): Promise<BacklogHashReport> {
  const { scope, global } = await analyzeScope(db, options);
  const limit = resolveLimit(options.limit);
  const budget = Math.min(limit, scope.duplicates.length);
  const hashed = countHashableRows(scope, budget);
  const probe = await probeDedupeIndex(
    db, scope.scope, scope.duplicates[0] ?? null, probeEnabled,
  );
  return buildReport(db, scope, global, {
    mode: 'PLAN',
    limit,
    budget,
    groupsResolved: scope.duplicates.slice(0, budget).map(toResolvedGroup),
    hashedRows: hashed.hashable,
    unhashableRows: scope.unhashableRows,
    probe,
  });
}

/** The APPLY — the bounded, atomic pass. */
export async function runBacklogHash(
  db: DatabaseAdapter, options: BacklogHashOptions, probeEnabled = false,
): Promise<BacklogHashReport> {
  const { scope, global } = await analyzeScope(db, options);
  const limit = resolveLimit(options.limit);
  assertNoHardStop(scope.duplicates);
  const budget = Math.min(limit, scope.duplicates.length);
  const resolved = scope.duplicates.slice(0, budget);
  const hashed = countHashableRows(scope, budget);
  await applyPass(db, resolved, hashed.writes, scope.scope.projectScope);
  const probe = await probeDedupeIndex(
    db, scope.scope, scope.duplicates[0] ?? null, probeEnabled,
  );
  return buildReport(db, scope, global, {
    mode: 'APPLY',
    limit,
    budget,
    groupsResolved: resolved.map(toResolvedGroup),
    hashedRows: hashed.hashable,
    unhashableRows: scope.unhashableRows,
    probe,
  });
}

/**
 * The HARD STOP — a group with more than 2 live rows (F‑m13).
 *
 * The pass is refused BEFORE any write: the group needs a MANUAL triage, the
 * batch is NOT retried automatically (a re-run would meet the same group).
 */
function assertNoHardStop(duplicates: CanonicalGroup[]): void {
  const hardStops = findHardStopGroups(duplicates);
  if (hardStops.length === 0) return;
  const ids = hardStops.map((group) => group.rowIds.join('+')).join(', ');
  throw new BacklogHashRefusal(
    DUPLICATE_RESOLUTION_PENDING,
    `a collision group holds more than 2 live rows — it needs a MANUAL triage: ${ids}`,
    { hardStopGroups: hardStops },
  );
}

/**
 * The atomic pass — resolve the duplicates, then backfill the hashes.
 *
 * The whole pass is ONE transaction: a REAL unique violation (`23505`) rolls
 * the pass back ⇒ ZERO writes survive (TDD §7.4.3).
 */
async function applyPass(
  db: DatabaseAdapter, resolved: CanonicalGroup[],
  writes: { id: number; hash: string }[], projectScope: string,
): Promise<void> {
  try {
    await runInTransaction(db, async () => {
      for (const group of resolved) {
        for (const row of pickMovedRows(group)) await moveDuplicateToFailed(db, row.id, projectScope);
      }
      await backfillContentHash(db, writes, projectScope);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw toDuplicateResolutionPending(err, { resolved: resolved.length });
    throw err;
  }
}
