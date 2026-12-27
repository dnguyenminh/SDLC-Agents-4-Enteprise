/**
 * SA4E-479 — MigrationDescriptor: one fixed entry of the admin Migrations registry.
 * The registry is the only source of ids; the client never names SQL, paths or scripts (BR-04).
 */

/** The 8 registry ids (FSD section 2). Order = display order. */
export const MIGRATION_IDS = [
  'm009-backlog-schema',
  'm010-chunk-schema',
  'm011-graph-unique-index',
  'm022-generation-tables',
  'v467-vector-migrate',
  'v467-vector-drain',
  'b468-backlog-drain',
  'g471-docgraph-backfill',
] as const;

/** A registry id. */
export type MigrationId = (typeof MIGRATION_IDS)[number];

/** Database engines the console can run against. */
export type ConsoleEngine = 'sqlite' | 'postgresql';

/** The CLI guard family that owns the env gates of a migration (TDD D1). */
export type GateFamilyId = 'chunk' | 'vector' | 'backlog';

/** Which existing logic backs a migration. */
export type ExecutorKind = 'controlled' | 'chunk' | 'vector' | 'backlog' | 'docgraph';

/** Static, code-owned description of one migration. */
export interface MigrationDescriptor {
  readonly id: MigrationId;
  /** Jira story that owns the logic. */
  readonly story: string;
  readonly description: string;
  readonly executor: ExecutorKind;
  readonly gateFamily: GateFamilyId;
  /** Controlled migration version (009/011/022) when `executor === 'controlled'`. */
  readonly controlledVersion?: number;
  readonly engines: readonly ConsoleEngine[];
  /** Registry ids that must be `applied` first. */
  readonly prerequisites: readonly MigrationId[];
  /** Operator-facing risk text shown in the list and the plan warnings. */
  readonly risk: string;
  /** Rollback logic name; only `v467-vector-migrate` has one (D7). */
  readonly rollback: string | null;
  readonly longRunning: boolean;
  readonly cancellable: boolean;
}
