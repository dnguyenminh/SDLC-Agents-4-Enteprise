/** SA4E-479 — status model of a migration (FSD section 3) and the target description. */
import type { ConsoleEngine, MigrationId } from './MigrationDescriptor.js';

/** Status values of one migration. */
export const MIGRATION_STATUSES = [
  'not-applied', 'partially-applied', 'applied', 'drift', 'failed',
] as const;

/** Status of one migration. */
export type MigrationStatus = (typeof MIGRATION_STATUSES)[number];

/** Status row returned by the list endpoint (built by FEAT-003). */
export interface MigrationStatusRow {
  readonly id: MigrationId;
  readonly status: MigrationStatus;
  readonly appliedAt: string | null;
}

/** The server's own database as the console sees it (TDD D3: never client-chosen). */
export interface TargetInfo {
  /** `current_database()` on PostgreSQL, `sqlite` on SQLite. */
  readonly database: string;
  readonly engine: ConsoleEngine;
  /** pgvector extension version, or null when absent / not applicable. */
  readonly pgvector: string | null;
  readonly isProduction: boolean;
}
