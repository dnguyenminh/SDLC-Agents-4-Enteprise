/**
 * SA4E-479 — BackupRepository: `migration_backups` rows (TDD 9). Insert and read only; no update
 * or delete path exists.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import type { BackupRecord } from '../models/BackupRecord.js';

/** Row -> record. */
function toRecord(r: Record<string, any>): BackupRecord {
  return {
    backupId: r.backup_id, databaseName: r.database_name, fileName: r.file_name, sha256: r.sha256,
    sizeBytes: Number(r.size_bytes), takenAt: r.taken_at, recordedBy: r.recorded_by, mode: r.mode,
    ...(r.note ? { note: r.note } : {}),
  };
}

/** Repository of backup records. */
export class BackupRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  /** Insert one record. */
  async insert(b: BackupRecord): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO migration_backups (backup_id, database_name, file_name, sha256, size_bytes, taken_at, recorded_by, mode, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.backupId, b.databaseName, b.fileName, b.sha256, b.sizeBytes, b.takenAt, b.recordedBy, b.mode, b.note ?? null]);
  }

  /** One record, or null. */
  async get(backupId: string): Promise<BackupRecord | null> {
    const row = await this.db.getAsync<Record<string, any>>('SELECT * FROM migration_backups WHERE backup_id = ?', [backupId]);
    return row ? toRecord(row) : null;
  }

  /** Newest records of a database (UI list). */
  async listFor(database: string, limit = 20): Promise<BackupRecord[]> {
    const rows = await this.db.allAsync<Record<string, any>>(
      'SELECT * FROM migration_backups WHERE database_name = ? ORDER BY taken_at DESC LIMIT ?', [database, limit]);
    return rows.map(toRecord);
  }

  /** Remove one stale backup record (does not fail if the dump file is already deleted on disk). */
  async delete(backupId: string): Promise<boolean> {
    const existing = await this.get(backupId);
    if (!existing) return false;
    await this.db.runAsync('DELETE FROM migration_backups WHERE backup_id = ?', [backupId]);
    return true;
  }
}
