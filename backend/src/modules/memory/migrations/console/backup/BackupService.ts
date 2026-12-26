/**
 * SA4E-479 — BackupService: capability, trigger and record of backups, and the guard-check-11
 * verification used at apply time (TDD 4, 8): record for this database, under 24 h old, and the
 * file checksum re-verified (a file replaced after recording is refused).
 */
import { randomUUID } from 'node:crypto';
import { ConsoleError } from '../models/ConsoleError.js';
import type { BackupRecord } from '../models/BackupRecord.js';
import type { TargetInfo } from '../models/MigrationStatus.js';
import type { BackupCapability, BackupCapabilityResult } from './BackupCapability.js';
import { verifyBackupFile, type BackupClaim } from './BackupRecorder.js';
import type { BackupRepository } from './BackupRepository.js';
import { triggerBackup, type DumpConnection, type DumpProgressHandler, type DumpRunner } from './BackupTrigger.js';

/** Validity of a backup for an apply (TDD 4 check 11). */
export const BACKUP_VALIDITY_MS = 24 * 60 * 60 * 1000;

/** Dependencies of the service. */
export interface BackupServiceDeps {
  readonly repo: BackupRepository;
  readonly capability: BackupCapability;
  /** Absolute backup directory (MIGRATION_BACKUP_DIR or backend/backups). */
  readonly dir: string;
  readonly runDump?: DumpRunner;
  readonly now?: () => number;
}

/** Backup facade for the routes and the guard chain. */
export class BackupService {
  constructor(private readonly deps: BackupServiceDeps) {}

  /** Can the server trigger a dump? */
  capability(serverVersion: string | null): Promise<BackupCapabilityResult> {
    return this.deps.capability.probe(serverVersion);
  }

  /** Trigger a dump and record it (`triggered`). @throws ConsoleError TRIGGER_UNAVAILABLE */
  async trigger(
    userId: string,
    target: TargetInfo,
    conn: DumpConnection,
    serverVersion: string,
    onProgress?: DumpProgressHandler,
  ): Promise<BackupRecord> {
    const cap = await this.capability(serverVersion);
    if (!cap.canTrigger) throw new ConsoleError('TRIGGER_UNAVAILABLE', cap.reason ?? 'pg_dump is not usable');
    const made = await triggerBackup(conn, this.deps.dir, this.deps.runDump, process.env, onProgress);
    return this.save({ ...made, databaseName: target.database, recordedBy: userId, mode: 'triggered' });
  }

  /** Verify and record an operator-made backup (`recorded`). @throws ConsoleError CHECKSUM_MISMATCH | VALIDATION_FAILED */
  async record(userId: string, target: TargetInfo, claim: BackupClaim & { takenAt: string; note?: string }): Promise<BackupRecord> {
    await verifyBackupFile(this.deps.dir, claim, target.engine);
    return this.save({ ...claim, sha256: claim.sha256.toLowerCase(), databaseName: target.database, recordedBy: userId, mode: 'recorded' });
  }

  /** Guard check 11. @throws ConsoleError BACKUP_REQUIRED */
  async verifyForApply(backupId: string | undefined, database: string, engine: TargetInfo['engine']): Promise<BackupRecord> {
    const rec = backupId ? await this.deps.repo.get(backupId) : null;
    if (!rec || rec.databaseName !== database) throw new ConsoleError('BACKUP_REQUIRED', 'a backup of this database must be recorded first');
    const age = (this.deps.now ?? Date.now)() - Date.parse(rec.takenAt);
    if (!(age >= 0 && age < BACKUP_VALIDITY_MS)) throw new ConsoleError('BACKUP_REQUIRED', 'the backup is older than 24 hours');
    try {
      await verifyBackupFile(this.deps.dir, rec, engine);
    } catch (err) {
      throw new ConsoleError('BACKUP_REQUIRED', `the backup file changed or is missing: ${(err as Error).message}`);
    }
    return rec;
  }

  /** Insert a new record with a fresh id. */
  private async save(r: Omit<BackupRecord, 'backupId'>): Promise<BackupRecord> {
    const rec: BackupRecord = { backupId: randomUUID(), ...r };
    await this.deps.repo.insert(rec);
    return rec;
  }
}
