/**
 * MigrationRunner — versioned schema migration system.
 * Replaces fragile try/catch ALTER TABLE approach (SA4E-26).
 * Implements BR-10 through BR-15.
 * SA4E-53: Uses SyncDatabaseAdapter instead of a raw Database handle.
 */

import type { SyncDatabaseAdapter, DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { migrate009PendingTaskBacklog } from './migrations/009-pending-task-backlog.js';
import { applyChunkMigration } from './migrations/010-add-knowledge-chunk.js';
import { applyGenerationMigration022 } from './migrations/022-generation-tables.js';

export interface Migration {
  version: number;
  name: string;
  up: string;
}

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

/** The legacy (boot-safe) migrations — unchanged behaviour. */
export const REGISTERED_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'add_project_id_column',
    up: [
      'ALTER TABLE knowledge_entries ADD COLUMN project_id TEXT DEFAULT NULL',
      'CREATE INDEX IF NOT EXISTS idx_ke_project_id ON knowledge_entries(project_id)',
      'CREATE INDEX IF NOT EXISTS idx_ke_scope_project ON knowledge_entries(scope, project_id)',
    ].join(';\n'),
  },
  {
    version: 2,
    name: 'add_workspace_id_column',
    up: [
      'ALTER TABLE knowledge_entries ADD COLUMN workspace_id TEXT DEFAULT NULL',
      'CREATE INDEX IF NOT EXISTS idx_ke_workspace_id ON knowledge_entries(workspace_id)',
      'CREATE INDEX IF NOT EXISTS idx_ke_scope_isolation ON knowledge_entries(scope, user_id, workspace_id, project_id)',
    ].join(';\n'),
  },
];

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

export class MigrationRunner {
  private readonly db: SyncDatabaseAdapter;

  constructor(db: SyncDatabaseAdapter) {
    this.db = db;
  }

  run(): { applied: number; skipped: number; total: number } {
    this.ensureTrackingTable();
    const applied = this.getAppliedVersions();
    let appliedCount = 0;
    let skippedCount = 0;

    // Downgrade detection (TA Decision #5)
    const maxDb = applied.length > 0 ? Math.max(...applied) : 0;
    const maxCode = REGISTERED_MIGRATIONS.length > 0
      ? REGISTERED_MIGRATIONS[REGISTERED_MIGRATIONS.length - 1].version
      : 0;
    if (maxDb > maxCode) {
      console.warn(
        `[MigrationRunner] DB version (${maxDb}) ahead of code (${maxCode}). Forward-only — continuing.`,
      );
    }

    for (const m of REGISTERED_MIGRATIONS) {
      if (applied.includes(m.version)) {
        skippedCount++;
        continue;
      }

      try {
        for (const stmt of m.up.split(';\n').filter(s => s.trim())) {
          try {
            this.db.exec(stmt);
          } catch (stmtErr: unknown) {
            const stmtMsg = stmtErr instanceof Error ? stmtErr.message : String(stmtErr);
            if (stmtMsg.includes('duplicate column')) {
              // SA4E-26 leftover — column already exists, continue
              console.info(`[MigrationRunner] v${m.version} (${m.name}): column exists, recording as applied.`);
            } else {
              throw stmtErr;
            }
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Migration v${m.version} (${m.name}) failed: ${msg}`, { cause: err });
      }

      this.db.run(
        'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
        [m.version, m.name, new Date().toISOString(), null],
      );
      appliedCount++;
    }

    if (appliedCount > 0) {
      console.info(`[MigrationRunner] Applied ${appliedCount} migration(s).`);
    }

    return { applied: appliedCount, skipped: skippedCount, total: REGISTERED_MIGRATIONS.length };
  }

  getAppliedVersions(): number[] {
    try {
      return (this.db.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version'))
        .map(r => r.version);
    } catch {
      return []; // Table doesn't exist yet
    }
  }

  getCurrentVersion(): number {
    const versions = this.getAppliedVersions();
    return versions.length > 0 ? Math.max(...versions) : 0;
  }

  private ensureTrackingTable(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        checksum TEXT
      )
    `);
  }
}
