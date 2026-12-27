/** SA4E-479 — backup record persisted in `migration_backups` (TDD sections 8, 9). */

/** `triggered` = made by the server, `recorded` = made by the operator and registered. */
export type BackupMode = 'triggered' | 'recorded';

/** A backup row. `fileName` is relative to the configured backup directory (never a path). */
export interface BackupRecord {
  readonly backupId: string;
  readonly databaseName: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly takenAt: string;
  readonly recordedBy: string;
  readonly mode: BackupMode;
  readonly note?: string;
}
