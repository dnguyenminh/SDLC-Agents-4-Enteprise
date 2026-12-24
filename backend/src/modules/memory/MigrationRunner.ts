/**
 * MigrationRunner — versioned schema migration system.
 * Replaces fragile try/catch ALTER TABLE approach (SA4E-26).
 * Implements BR-10 through BR-15.
 * SA4E-53: Uses SyncDatabaseAdapter instead of a raw Database handle.
 */

import type { SyncDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { isMissingTableError } from '../../database/errors/missing-relation.js';

export * from './migrations/controlled-migrations.js';

export interface Migration {
  version: number;
  name: string;
  up: string;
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

export class MigrationRunner {
  private readonly db: SyncDatabaseAdapter;

  constructor(db: SyncDatabaseAdapter) {
    this.db = db;
  }

  run(): { applied: number; skipped: number; total: number } {
    this.ensureTrackingTable();
    const applied = this.getAppliedVersions();
    this.warnIfDbAheadOfCode(applied);
    let appliedCount = 0;
    for (const m of REGISTERED_MIGRATIONS) {
      if (applied.includes(m.version)) continue;
      this.applyUp(m);
      this.db.run(
        'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
        [m.version, m.name, new Date().toISOString(), null],
      );
      appliedCount++;
    }
    if (appliedCount > 0) console.info(`[MigrationRunner] Applied ${appliedCount} migration(s).`);
    const total = REGISTERED_MIGRATIONS.length;
    return { applied: appliedCount, skipped: REGISTERED_MIGRATIONS.filter(m => applied.includes(m.version)).length, total };
  }
  /** Downgrade detection (TA Decision #5): forward-only, so a DB ahead of the code only warns. */
  private warnIfDbAheadOfCode(applied: number[]): void {
    const maxDb = applied.length > 0 ? Math.max(...applied) : 0;
    const maxCode = REGISTERED_MIGRATIONS.length > 0
      ? REGISTERED_MIGRATIONS[REGISTERED_MIGRATIONS.length - 1].version
      : 0;
    if (maxDb > maxCode) {
      console.warn(`[MigrationRunner] DB version (${maxDb}) ahead of code (${maxCode}). Forward-only — continuing.`);
    }
  }
  /** Execute the statements of one migration; an already-existing column (SA4E-26 leftover) is tolerated. */
  private applyUp(m: Migration): void {
    try {
      for (const stmt of m.up.split(';\n').filter(s => s.trim())) this.execStatement(m, stmt);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Migration v${m.version} (${m.name}) failed: ${msg}`, { cause: err });
    }
  }
  private execStatement(m: Migration, stmt: string): void {
    try {
      this.db.exec(stmt);
    } catch (stmtErr: unknown) {
      const stmtMsg = stmtErr instanceof Error ? stmtErr.message : String(stmtErr);
      if (!stmtMsg.includes('duplicate column')) throw stmtErr;
      console.info(`[MigrationRunner] v${m.version} (${m.name}): column exists, recording as applied.`);
    }
  }
  getAppliedVersions(): number[] {
    try {
      return (this.db.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version'))
        .map(r => r.version);
    } catch (err) {
      if (!isMissingTableError(err)) throw err; // only "table doesn't exist yet" is tolerated
      return [];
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
