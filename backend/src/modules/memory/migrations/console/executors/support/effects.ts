/**
 * SA4E-479 — small shared helpers of the executors: effects building, fingerprints,
 * status derivation from probe items, connection and cancel checks.
 */
import { createHash } from 'node:crypto';
import { ConsoleError } from '../../models/ConsoleError.js';
import type { ExecContext, PgQueryClient, PlanEffects } from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import type { LedgerSnapshotRow } from '../../models/PlanRecord.js';
import { checksumStatements } from '../../plan/PlanHasher.js';
import { canonicalJson } from '../../util/canonicalJson.js';

/** One probed step of a migration: present in the live schema or still pending. */
export interface ProbeItem {
  readonly step: string;
  readonly present: boolean;
}

/** Inputs of `buildEffects`. */
export interface EffectsInput {
  readonly statements: readonly string[];
  readonly warnings?: readonly string[];
  readonly ledgerSnapshot?: readonly LedgerSnapshotRow[];
  readonly report: Record<string, unknown>;
  /** Defaults to the statement count. */
  readonly changes?: number;
}

/** Build the plan effects with the effects checksum over the statement list. */
export function buildEffects(input: EffectsInput): PlanEffects {
  return {
    statements: input.statements,
    effectsChecksum: checksumStatements(input.statements),
    changes: input.changes ?? input.statements.length,
    warnings: input.warnings ?? [],
    ledgerSnapshot: input.ledgerSnapshot ?? [],
    report: input.report,
  };
}

/** SHA-256 over the canonical JSON of a state snapshot. */
export function fingerprintOf(state: unknown): string {
  return createHash('sha256').update(canonicalJson(state)).digest('hex');
}

/** applied / not-applied / partially-applied from probe items. */
export function statusFromItems(items: readonly ProbeItem[]): MigrationStatus {
  const present = items.filter((i) => i.present).length;
  if (present === items.length) return 'applied';
  return present === 0 ? 'not-applied' : 'partially-applied';
}

/** The dedicated pg client of a PostgreSQL-only executor. @throws ConsoleError ENGINE_NOT_SUPPORTED */
export function requireConnection(ctx: ExecContext): PgQueryClient {
  if (ctx.target.engine !== 'postgresql' || !ctx.connection) {
    throw new ConsoleError('ENGINE_NOT_SUPPORTED', 'this migration needs PostgreSQL with a dedicated connection');
  }
  return ctx.connection;
}

/** True once the job was cancelled (checked only at batch boundaries). */
export function isCancelled(ctx: ExecContext): boolean {
  return ctx.signal.aborted;
}
