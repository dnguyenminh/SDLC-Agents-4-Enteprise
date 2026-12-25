/** SA4E-479 — plan models: the hash input (TDD 6.1) and the stored plan (BR-06). */
import type { MigrationId } from './MigrationDescriptor.js';

/** `apply` for the forward migration, `rollback` for the vector rollback. */
export type PlanKind = 'apply' | 'rollback';

/** One ledger row of the migration, part of the plan hash. */
export interface LedgerSnapshotRow {
  readonly version: number;
  readonly checksum: string;
  readonly applied_at: string;
}

/** Everything the plan hash covers (TDD 6.1). */
export interface PlanHashInput {
  readonly migrationId: MigrationId;
  readonly kind: PlanKind;
  readonly database: string;
  readonly engine: string;
  readonly effectsChecksum: string;
  readonly ledgerSnapshot: readonly LedgerSnapshotRow[];
  readonly stateFingerprint: string;
}

/** A plan held in the in-memory store; bound to user, id, database and kind. */
export interface PlanRecord {
  readonly planId: string;
  readonly planHash: string;
  readonly migrationId: MigrationId;
  readonly kind: PlanKind;
  readonly database: string;
  readonly userId: string;
  /** Epoch ms. */
  readonly createdAt: number;
  /** Epoch ms; `createdAt` + 15 minutes. */
  readonly expiresAt: number;
  readonly hashInput: PlanHashInput;
}
