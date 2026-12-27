/**
 * The CONTROLLED-ONLY migration registry — SA4E-460 / C2, SA4E-468, SA4E-462.
 * Split out of `MigrationRunner.ts` (200-line gate); `MigrationRunner` re-exports it.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { migrate009PendingTaskBacklog } from './009-pending-task-backlog.js';
import { applyChunkMigration } from './010-add-knowledge-chunk.js';
import { applyKbGraphMigration011, KB_GRAPH_UNIQUE_NAME, KB_GRAPH_UNIQUE_VERSION } from './011-kb-graph-unique-index.js';
import { applyGenerationMigration022 } from './022-generation-tables.js';
/**
 * The CONTROLLED-ONLY registry — SA4E-460 / C2 (TDD §4.6).
 *
 * Versions 9 and 10 are owned by the controlled CLI path: the boot path and
 * the legacy `run()` can NEVER invoke them. `run()` only iterates
 * `REGISTERED_MIGRATIONS`; a controlled version is reachable exclusively via
 * `runControlledMigration(version, db, options)`.
 */
export interface ControlledMigrationOptions {
  readonly appliedBy?: string;
  readonly backupRef?: string;
}

export interface ControlledMigration {
  readonly version: number;
  readonly name: string;
  readonly owner: string;
  readonly apply: (db: DatabaseAdapter, options: ControlledMigrationOptions) => Promise<unknown>;
}

/** The controlled-only migrations — the boot path can never reach them. */
export const CONTROLLED_MIGRATIONS: readonly ControlledMigration[] = [
  {
    version: 9,
    name: 'pending_task_backlog',
    owner: 'SA4E-468',
    apply: (db: DatabaseAdapter) => migrate009PendingTaskBacklog(db),
  },
  {
    version: 10,
    name: 'add_knowledge_chunk',
    owner: 'SA4E-460',
    apply: (db: DatabaseAdapter, options: ControlledMigrationOptions) => applyChunkMigration(db, {
      appliedBy: options.appliedBy ?? 'system',
      backupRef: options.backupRef ?? 'manual',
    }),
  },
  {
    version: KB_GRAPH_UNIQUE_VERSION,
    name: KB_GRAPH_UNIQUE_NAME,
    owner: 'SA4E-471',
    apply: (db: DatabaseAdapter) => applyKbGraphMigration011(db),
  },
  {
    version: 22,
    name: 'generation_tables',
    owner: 'SA4E-462',
    apply: (db: DatabaseAdapter, options: ControlledMigrationOptions) => applyGenerationMigration022(db, {
      appliedBy: options.appliedBy ?? 'system',
      backupRef: options.backupRef ?? 'manual',
    }),
  },
];

/** Is the version a controlled-only migration (never applied by `run()`)? */
export function isControlledMigration(version: number): boolean {
  return CONTROLLED_MIGRATIONS.some((migration) => migration.version === version);
}

/** The controlled migration of the version — `undefined` when it is not controlled. */
export function getControlledMigration(version: number): ControlledMigration | undefined {
  return CONTROLLED_MIGRATIONS.find((migration) => migration.version === version);
}

/** The versions the controlled registry owns. */
export function listControlledMigrationVersions(): number[] {
  return CONTROLLED_MIGRATIONS.map((migration) => migration.version).sort((a, b) => a - b);
}

/** Run ONE controlled migration — the only path to versions 9 and 10. */
export async function runControlledMigration(
  version: number, db: DatabaseAdapter, options: ControlledMigrationOptions = {},
): Promise<unknown> {
  const migration = getControlledMigration(version);
  if (!migration) throw new Error(`no controlled migration registered for version ${version}`);
  return migration.apply(db, options);
}
